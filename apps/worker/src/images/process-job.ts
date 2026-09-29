import type { Database } from '@tema/db';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';
import { type S3Client, S3Error } from '@tema/storage/s3';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import type { Logger } from '../logger.ts';
import {
  IMAGE_MAX_UPLOAD_BYTES,
  PermanentImageError,
  type PermanentImageReason,
  type ProcessedImage,
  processImage,
} from './pipeline.ts';
import { warmImgcache } from './warmup.ts';

// Выполнение одной задачи `images.process` (PLAN §10): загрузка админки из S3 → pipeline.ts →
// обработанный оригинал в S3 под ключом sha256 → запись в БД → прогрев пресетов в imgcache.
//
// Идемпотентность и повторы:
// - ключ объекта — хеш содержимого: повтор кладёт тот же объект (HEAD → PUT только если нет);
// - фото товара пишется только из статуса pending: повтор после успеха — «skipped»;
// - аватар, картинка категории или плитки и баннер бота пишутся, только если эта загрузка всё
//   ещё ожидается: CatalogWriter (баннер — admin API) ставит `*upload_key` вместе с задачей и
//   обнуляет его при удалении картинки, worker сравнивает его с `upload_key` задачи под
//   FOR UPDATE и обнуляет после записи. Старая задача (повтор после сбоя, пока модератор
//   загрузил новую картинку или удалил эту) — «skipped»;
// - постоянные ошибки (битый файл, формат, размер, нет загрузки) завершают задачу без повторов,
//   фото получает failed с причиной; временные (S3, БД) — исключение → повтор pg-boss, а на
//   последней попытке фото тоже помечается failed, чтобы не висеть в pending;
// - прошлая попытка оборвалась вместе с процессом (OOM и т. п.) — не декодируем файл снова,
//   фото failed (`previousAttemptDied`); задачу, упавшую окончательно по любой причине,
//   дочищает обработчик очереди недоставленных (`failDeadImagesJob`).
//
// Отклонение: каталог здесь пишет не CatalogWriter (§9), а worker — только поля результата
// обработки (`product_images` ready/failed, `avatar_*`, `image_key`, `*_upload_key`).
// CatalogWriter живёт в apps/api; версию каталога (§6.4) всё так же поднимает триггер БД, а
// изменения аватара и картинок пишутся в audit_log от имени системы (actor_id = NULL).

/** Кэш обработанных оригиналов: ключ по содержимому, объект не меняется никогда. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const uploadKey = z.string().min(1).max(1024);
const imageJobSchemas = [
  z.object({ target: z.literal('product_image'), image_id: z.uuid() }),
  z.object({ target: z.literal('supplier_avatar'), supplier_id: z.uuid(), upload_key: uploadKey }),
  z.object({ target: z.literal('category_image'), category_id: z.uuid(), upload_key: uploadKey }),
  z.object({ target: z.literal('tile_image'), tile_id: z.uuid(), upload_key: uploadKey }),
  z.object({
    target: z.literal('bot_banner'),
    banner: z.string().regex(/^[a-z0-9]+$/),
    upload_key: uploadKey,
  }),
] as const;
/**
 * Товар стал Hot после обработки фото: прогреть пресет карусели `hot` у готовых фото, без
 * повторной обработки. Ставит CatalogWriter при переходе `is_hot` false → true.
 */
const hotJobSchema = z.object({ target: z.literal('product_hot'), product_id: z.uuid() });
/** Данные задачи приходят из БД (их ставит API) — проверяем форму `ImagesProcessJob`. */
const jobSchema = z.discriminatedUnion('target', [...imageJobSchemas, hotJobSchema]);

/** Задачи images.process, которые понимает worker; `ImagesProcessJob` из @tema/db — их часть. */
export type ImagesJob = z.infer<typeof jobSchema>;
type ImageJob = Exclude<ImagesJob, { target: 'product_hot' }>;
type SingleImageJob = Exclude<ImageJob, { target: 'product_image' }>;

/**
 * Какие пресеты (§5.4) прогревать для сущности — только те, где она показывается:
 * фото товара — сетка (`card`) и галерея (`gallery`), у Hot-товара ещё карусель (`hot`, 9326);
 * аватар поставщика — список (`supplier-thumb`) и страница (`supplier-hero`); картинка
 * подкатегории — `thumb`; плитки — `tile`. Баннер бота в Telegram уходит из S3 (§12.8), через
 * imgcache его смотрит только админка — прогревать нечего.
 */
export const WARMUP_PRESETS = {
  product_image: ['card', 'gallery'],
  supplier_avatar: ['supplier-thumb', 'supplier-hero'],
  category_image: ['thumb'],
  tile_image: ['tile'],
  bot_banner: [],
} as const satisfies Record<ImageJob['target'], readonly ImgproxyPreset[]>;

/** Пресет карусели «Горячие предложения» (9326): фото Hot-товаров. */
const HOT_PRESET = 'hot' satisfies ImgproxyPreset;

/** Причина для модератора, когда попытка оборвалась вместе с процессом worker. */
export const INTERRUPTED_MESSAGE =
  'обработка оборвалась: worker перезапустился посреди обработки (возможно, не хватило памяти) — ' +
  'уменьшите разрешение или сохраните как JPEG и загрузите ещё раз';

export type ImagesProcessOutcome =
  | {
      readonly status: 'ready';
      readonly key: string;
      readonly width: number;
      readonly height: number;
      /** Сколько URL пресетов прогрето (200 от imgcache). */
      readonly warmed: number;
    }
  | {
      /** `product_hot`: прогрет пресет `hot` у готовых фото товара. */
      readonly status: 'warmed';
      readonly photos: number;
      readonly warmed: number;
    }
  | {
      readonly status: 'failed';
      readonly reason: PermanentImageReason | 'invalid_job' | 'interrupted' | 'retries_exhausted';
      readonly message: string;
    }
  | {
      readonly status: 'skipped';
      readonly reason: 'target_missing' | 'not_pending' | 'not_hot';
    };

export interface ImagesProcessContext {
  readonly db: Database;
  readonly logger: Logger;
  readonly s3: S3Client;
  /** Прогрев imgcache; `undefined` — без прогрева. */
  readonly warmup:
    | { readonly signer: ImgproxySigner; readonly imgcacheUrl: string; readonly timeoutMs?: number }
    | undefined;
}

export interface JobAttempt {
  /** Попытка последняя (`retryCount >= retryLimit`): временная ошибка станет окончательной. */
  readonly lastAttempt: boolean;
  /**
   * Прошлая попытка оборвалась вместе с процессом: pg-boss снял задачу по heartbeat (OOM-kill,
   * SIGKILL, падение хоста; реже — связь с БД пропала дольше heartbeat). Повторное
   * декодирование того же файла, скорее всего, снова уронит worker — поэтому без него: фото
   * failed, аватар и картинки остаются прежними, модератор загружает файл заново.
   */
  readonly previousAttemptDied?: boolean;
  /** Сигнал pg-boss (истёк `expireInSeconds`, остановка worker). */
  readonly signal?: AbortSignal;
}

/** Куда записать результат обработки — своя реализация для каждого вида цели. */
interface Target {
  readonly uploadKey: string;
  /** Записать результат; `false` — цель уже не ждёт (удалена, обработана, заменена). */
  apply(image: ProcessedImage): Promise<boolean>;
  /** Пресеты прогрева — после записи: Hot мог включиться, пока шла обработка. */
  presets(): Promise<readonly ImgproxyPreset[]>;
  /** Окончательная ошибка: фото — failed с причиной; остальное — сброс ожидания и журнал. */
  fail(message: string): Promise<void>;
}

type Resolved = Target | { readonly skip: 'target_missing' | 'not_pending' };

type AuditEntity = 'suppliers' | 'categories' | 'tiles' | 'bot_assets';

async function audit(
  db: Database,
  action: 'image_processed' | 'image_failed',
  entity: AuditEntity,
  entityId: string,
  diff: Record<string, unknown>,
): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({ actor_id: null, action, entity, entity_id: entityId, diff: JSON.stringify(diff) })
    .execute();
}

async function resolveProductImage(db: Database, imageId: string): Promise<Resolved> {
  const row = await db
    .selectFrom('product_images')
    .select(['id', 'product_id', 'upload_key', 'status'])
    .where('id', '=', imageId)
    .executeTakeFirst();
  if (row === undefined) return { skip: 'target_missing' };
  if (row.status !== 'pending') return { skip: 'not_pending' };
  const fail = async (message: string) => {
    await db
      .updateTable('product_images')
      .set({ status: 'failed', error: message.slice(0, 500) })
      .where('id', '=', row.id)
      .where('status', '=', 'pending')
      .execute();
  };
  if (row.upload_key === null) {
    await fail('у фото нет загрузки');
    return { skip: 'not_pending' };
  }
  return {
    uploadKey: row.upload_key,
    async apply(image) {
      const result = await db
        .updateTable('product_images')
        .set({
          status: 'ready',
          s3_key: image.key,
          width: image.width,
          height: image.height,
          thumbhash: image.thumbhash,
          error: null,
        })
        .where('id', '=', row.id)
        .where('status', '=', 'pending')
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },
    async presets() {
      // is_hot читаем после записи фото: если Hot включили раньше — прогреем здесь, если позже —
      // фото уже ready, и его прогреет задача `product_hot` от CatalogWriter.
      const product = await db
        .selectFrom('products')
        .select('is_hot')
        .where('id', '=', row.product_id)
        .executeTakeFirst();
      return product?.is_hot === true
        ? [...WARMUP_PRESETS.product_image, HOT_PRESET]
        : WARMUP_PRESETS.product_image;
    },
    fail,
  };
}

/** Картинка сущности без своей строки: результат и ожидаемая загрузка — в строке сущности. */
interface SingleImageSpec {
  readonly table: AuditEntity;
  /** Первичный ключ строки: `id`, у баннеров бота — ключ слота (`bot_assets.key`). */
  readonly idColumn: 'id' | 'key';
  readonly id: string;
  /** Ключ обработанной картинки. */
  readonly keyColumn: 'avatar_key' | 'image_key' | 's3_key';
  /** Ожидаемая загрузка: ставит CatalogWriter вместе с задачей, обнуляет удаление картинки. */
  readonly pendingColumn: 'avatar_upload_key' | 'image_upload_key' | 'upload_key';
  /** Что ещё записать вместе с ключом. */
  readonly extra: (image: ProcessedImage) => readonly RawBuilder<unknown>[];
  readonly presets: readonly ImgproxyPreset[];
}

function singleImageSpec(job: SingleImageJob): SingleImageSpec {
  switch (job.target) {
    case 'supplier_avatar':
      return {
        table: 'suppliers',
        idColumn: 'id',
        id: job.supplier_id,
        keyColumn: 'avatar_key',
        pendingColumn: 'avatar_upload_key',
        extra: (image) => [
          sql`avatar_w = ${image.width}`,
          sql`avatar_h = ${image.height}`,
          sql`avatar_thumbhash = ${image.thumbhash}`,
        ],
        presets: WARMUP_PRESETS.supplier_avatar,
      };
    case 'category_image':
    case 'tile_image':
      return {
        table: job.target === 'category_image' ? 'categories' : 'tiles',
        idColumn: 'id',
        id: job.target === 'category_image' ? job.category_id : job.tile_id,
        keyColumn: 'image_key',
        pendingColumn: 'image_upload_key',
        extra: () => [],
        presets: WARMUP_PRESETS[job.target],
      };
    case 'bot_banner':
      // Новый баннер — прежний `file_id` Telegram больше не годится: следующая отправка
      // загрузит картинку заново (§7.1, §12.8).
      return {
        table: 'bot_assets',
        idColumn: 'key',
        id: job.banner,
        keyColumn: 's3_key',
        pendingColumn: 'upload_key',
        extra: (image) => [
          sql`width = ${image.width}`,
          sql`height = ${image.height}`,
          sql`telegram_file_id = NULL`,
          sql`telegram_file_key = NULL`,
        ],
        presets: WARMUP_PRESETS.bot_banner,
      };
  }
}

async function resolveSingleImage(db: Database, job: SingleImageJob): Promise<Resolved> {
  const spec = singleImageSpec(job);
  const table = sql.table(spec.table);
  const idColumn = sql.ref(spec.idColumn);
  const key = sql.ref(spec.keyColumn);
  const pending = sql.ref(spec.pendingColumn);
  const { rows } = await sql<{ pending: string | null }>`
    SELECT ${pending} AS pending FROM ${table} WHERE ${idColumn} = ${spec.id}
  `.execute(db);
  const row = rows[0];
  if (row === undefined) return { skip: 'target_missing' };
  // Загрузку заменили новой или картинку удалили: результат этой задачи уже не нужен.
  if (row.pending !== job.upload_key) return { skip: 'not_pending' };
  return {
    uploadKey: job.upload_key,
    apply: (image) =>
      db.transaction().execute(async (trx) => {
        const { rows: locked } = await sql<{ current: string | null; pending: string | null }>`
          SELECT ${key} AS current, ${pending} AS pending
          FROM ${table} WHERE ${idColumn} = ${spec.id} FOR UPDATE
        `.execute(trx);
        const before = locked[0];
        if (before === undefined || before.pending !== job.upload_key) return false;
        const assignments = [
          sql`${key} = ${image.key}`,
          ...spec.extra(image),
          sql`${pending} = NULL`,
        ];
        await sql`UPDATE ${table} SET ${sql.join(assignments)} WHERE ${idColumn} = ${spec.id}`.execute(
          trx,
        );
        await audit(trx, 'image_processed', spec.table, spec.id, {
          upload_key: job.upload_key,
          [spec.keyColumn]: [before.current, image.key],
        });
        return true;
      }),
    presets: async () => spec.presets,
    async fail(message) {
      // Прежняя картинка остаётся; ожидание снимается, только если ждали именно эту загрузку.
      const result = await sql`
        UPDATE ${table} SET ${pending} = NULL
        WHERE ${idColumn} = ${spec.id} AND ${pending} = ${job.upload_key}
      `.execute(db);
      if ((result.numAffectedRows ?? 0n) > 0n) {
        await audit(db, 'image_failed', spec.table, spec.id, {
          upload_key: job.upload_key,
          error: message,
        });
      }
    },
  };
}

function resolveTarget(db: Database, job: ImageJob): Promise<Resolved> {
  return job.target === 'product_image'
    ? resolveProductImage(db, job.image_id)
    : resolveSingleImage(db, job);
}

/** Загрузка из S3: «нет объекта» и «слишком большой» — постоянные ошибки. */
async function download(s3: S3Client, key: string): Promise<Buffer> {
  try {
    const object = await s3.getObject(key, { maxBytes: IMAGE_MAX_UPLOAD_BYTES });
    return object.body;
  } catch (error) {
    if (error instanceof S3Error && error.code === 'NoSuchKey') {
      throw new PermanentImageError('missing_upload', 'загрузка не найдена в S3', { cause: error });
    }
    if (error instanceof S3Error && error.code === 'EntityTooLarge') {
      throw new PermanentImageError('too_large', `файл больше ${IMAGE_MAX_UPLOAD_BYTES} байт`, {
        cause: error,
      });
    }
    throw error;
  }
}

async function warm(
  ctx: ImagesProcessContext,
  keys: readonly string[],
  presets: readonly ImgproxyPreset[],
  log: Logger,
  signal: AbortSignal | undefined,
): Promise<number> {
  if (ctx.warmup === undefined) return 0;
  const { signer, imgcacheUrl, timeoutMs } = ctx.warmup;
  const result = await warmImgcache({
    imgcacheUrl,
    paths: keys.flatMap((key) => signer.warmupUrls(key, presets)),
    logger: log,
    ...(signal === undefined ? {} : { signal }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  return result.ok;
}

/** `product_hot`: прогрев пресета `hot` у готовых фото товара, если он всё ещё Hot. */
async function warmHotProduct(
  ctx: ImagesProcessContext,
  productId: string,
  log: Logger,
  signal: AbortSignal | undefined,
): Promise<ImagesProcessOutcome> {
  const product = await ctx.db
    .selectFrom('products')
    .select('is_hot')
    .where('id', '=', productId)
    .executeTakeFirst();
  if (product === undefined) return { status: 'skipped', reason: 'target_missing' };
  if (!product.is_hot) return { status: 'skipped', reason: 'not_hot' };
  const photos = await ctx.db
    .selectFrom('product_images')
    .select('s3_key')
    .where('product_id', '=', productId)
    .where('status', '=', 'ready')
    .where('s3_key', 'is not', null)
    .orderBy('sort_order')
    .execute();
  const keys = photos.flatMap((photo) => (photo.s3_key === null ? [] : [photo.s3_key]));
  const warmed = await warm(ctx, keys, [HOT_PRESET], log, signal);
  log.info({ productId, photos: keys.length, warmed }, 'images.process: прогрет пресет hot');
  return { status: 'warmed', photos: keys.length, warmed };
}

function parseJob(ctx: ImagesProcessContext, data: unknown): ImagesJob | undefined {
  const parsed = jobSchema.safeParse(data);
  if (parsed.success) return parsed.data;
  ctx.logger.error({ issues: parsed.error.issues }, 'images.process: неверные данные задачи');
  return undefined;
}

/** Выполняет задачу. Временные ошибки пробрасываются — pg-boss повторит задачу. */
export async function runImagesProcess(
  ctx: ImagesProcessContext,
  data: unknown,
  attempt: JobAttempt,
): Promise<ImagesProcessOutcome> {
  const job = parseJob(ctx, data);
  if (job === undefined) {
    return { status: 'failed', reason: 'invalid_job', message: 'неверные данные задачи' };
  }
  const log = ctx.logger.child({ target: job.target });
  if (job.target === 'product_hot') {
    return warmHotProduct(ctx, job.product_id, log, attempt.signal);
  }

  const target = await resolveTarget(ctx.db, job);
  if ('skip' in target) {
    log.info({ job, reason: target.skip }, 'images.process: цель не ждёт обработки, пропуск');
    return { status: 'skipped', reason: target.skip };
  }
  if (attempt.previousAttemptDied === true) {
    log.error({ job }, 'images.process: прошлая попытка оборвалась вместе с процессом — отказ');
    await target.fail(INTERRUPTED_MESSAGE);
    return { status: 'failed', reason: 'interrupted', message: INTERRUPTED_MESSAGE };
  }

  try {
    const upload = await download(ctx.s3, target.uploadKey);
    const image = await processImage(upload);
    if ((await ctx.s3.headObject(image.key)) === null) {
      await ctx.s3.putObject(image.key, image.body, {
        contentType: image.contentType,
        cacheControl: IMAGE_CACHE_CONTROL,
      });
    }
    if (!(await target.apply(image))) {
      log.info({ job }, 'images.process: цель изменилась во время обработки, пропуск');
      return { status: 'skipped', reason: 'not_pending' };
    }

    const warmed = await warm(ctx, [image.key], await target.presets(), log, attempt.signal);
    log.info(
      { job, key: image.key, width: image.width, height: image.height, warmed },
      'images.process: готово',
    );
    return { status: 'ready', key: image.key, width: image.width, height: image.height, warmed };
  } catch (error) {
    if (error instanceof PermanentImageError) {
      log.warn({ job, reason: error.reason, err: error }, 'images.process: файл отклонён');
      await target.fail(error.message);
      return { status: 'failed', reason: error.reason, message: error.message };
    }
    if (attempt.lastAttempt) {
      const reason =
        error instanceof S3Error ? `S3 ${error.status} ${error.code}` : 'сбой обработки';
      await target.fail(`не удалось обработать после повторов: ${reason}`).catch(() => {});
    }
    throw error;
  }
}

/**
 * Задача images.process упала окончательно (повторы исчерпаны) и попала в очередь
 * недоставленных. Обычно цель уже помечена на последней попытке; здесь дочищается то, что
 * осталось: процесс умер посреди последней попытки, и фото иначе висело бы в pending навсегда.
 */
export async function failDeadImagesJob(
  ctx: ImagesProcessContext,
  data: unknown,
  diedMidJob: boolean,
): Promise<ImagesProcessOutcome> {
  const job = parseJob(ctx, data);
  if (job === undefined) {
    return { status: 'failed', reason: 'invalid_job', message: 'неверные данные задачи' };
  }
  // Прогрев не оставляет незавершённых записей.
  if (job.target === 'product_hot') return { status: 'skipped', reason: 'not_pending' };
  const target = await resolveTarget(ctx.db, job);
  if ('skip' in target) return { status: 'skipped', reason: target.skip };
  const message = diedMidJob
    ? INTERRUPTED_MESSAGE
    : 'не удалось обработать после повторов: сбой обработки';
  ctx.logger.error({ job, diedMidJob }, 'images.process: задача не выполнена после повторов');
  await target.fail(message);
  return { status: 'failed', reason: diedMidJob ? 'interrupted' : 'retries_exhausted', message };
}
