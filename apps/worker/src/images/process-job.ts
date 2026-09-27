import type { Database, ImagesProcessJob } from '@tema/db';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';
import { type S3Client, S3Error } from '@tema/storage/s3';
import { sql } from 'kysely';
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
// - аватар/картинка категории/плитки обновляются, только если ключ изменился (без лишнего
//   подъёма версии каталога);
// - постоянные ошибки (битый файл, формат, размер, нет загрузки) завершают задачу без повторов,
//   фото получает failed с причиной; временные (S3, БД) — исключение → повтор pg-boss, а на
//   последней попытке фото тоже помечается failed, чтобы не висеть в pending.
//
// Отклонение: каталог здесь пишет не CatalogWriter (§9), а worker — только поля результата
// обработки (`product_images` ready/failed, `avatar_*`, `image_key`). CatalogWriter живёт в
// apps/api; версию каталога (§6.4) всё так же поднимает триггер БД, а изменения аватара и
// картинок пишутся в audit_log от имени системы (actor_id = NULL).

/** Кэш обработанных оригиналов: ключ по содержимому, объект не меняется никогда. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Какие пресеты (§5.4) прогревать для сущности — только те, где она показывается:
 * фото товара — сетка (`card`) и галерея (`gallery`), у Hot-товара ещё карусель (`hot`, 9326);
 * аватар поставщика — список (`supplier-thumb`) и страница (`supplier-hero`); картинка
 * подкатегории — `thumb`; плитки — `tile`.
 */
export const WARMUP_PRESETS = {
  product_image: ['card', 'gallery'],
  supplier_avatar: ['supplier-thumb', 'supplier-hero'],
  category_image: ['thumb'],
  tile_image: ['tile'],
} as const satisfies Record<ImagesProcessJob['target'], readonly ImgproxyPreset[]>;

const uploadKey = z.string().min(1).max(1024);
/** Данные задачи приходят из БД (их ставит API) — проверяем форму `ImagesProcessJob`. */
const jobSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('product_image'), image_id: z.uuid() }),
  z.object({ target: z.literal('supplier_avatar'), supplier_id: z.uuid(), upload_key: uploadKey }),
  z.object({ target: z.literal('category_image'), category_id: z.uuid(), upload_key: uploadKey }),
  z.object({ target: z.literal('tile_image'), tile_id: z.uuid(), upload_key: uploadKey }),
]);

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
      readonly status: 'failed';
      readonly reason: PermanentImageReason | 'invalid_job';
      readonly message: string;
    }
  | { readonly status: 'skipped'; readonly reason: 'target_missing' | 'not_pending' };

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
  /** Сигнал pg-boss (истёк `expireInSeconds`, остановка worker). */
  readonly signal?: AbortSignal;
}

/** Куда записать результат обработки — своя реализация для каждого вида цели. */
interface Target {
  readonly uploadKey: string;
  readonly presets: readonly ImgproxyPreset[];
  /** Записать результат; `false` — цель уже не ждёт (удалена, обработана). */
  apply(image: ProcessedImage): Promise<boolean>;
  /** Окончательная ошибка: фото — failed с причиной; остальное — запись в журнал. */
  fail(message: string): Promise<void>;
}

type Resolved = Target | { readonly skip: 'target_missing' | 'not_pending' };

async function audit(
  db: Database,
  action: 'image_processed' | 'image_failed',
  entity: 'suppliers' | 'categories' | 'tiles',
  entityId: string,
  diff: Record<string, unknown>,
): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({ actor_id: null, action, entity, entity_id: entityId, diff: JSON.stringify(diff) })
    .execute();
}

async function resolveTarget(db: Database, job: ImagesProcessJob): Promise<Resolved> {
  switch (job.target) {
    case 'product_image': {
      const row = await db
        .selectFrom('product_images as pi')
        .innerJoin('products as p', 'p.id', 'pi.product_id')
        .select(['pi.id', 'pi.upload_key', 'pi.status', 'p.is_hot'])
        .where('pi.id', '=', job.image_id)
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
        presets: row.is_hot
          ? [...WARMUP_PRESETS.product_image, 'hot']
          : WARMUP_PRESETS.product_image,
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
        fail,
      };
    }

    case 'supplier_avatar': {
      const exists = await db
        .selectFrom('suppliers')
        .select('id')
        .where('id', '=', job.supplier_id)
        .executeTakeFirst();
      if (exists === undefined) return { skip: 'target_missing' };
      return {
        uploadKey: job.upload_key,
        presets: WARMUP_PRESETS.supplier_avatar,
        apply: (image) =>
          db.transaction().execute(async (trx) => {
            const before = await trx
              .selectFrom('suppliers')
              .select('avatar_key')
              .where('id', '=', job.supplier_id)
              .forUpdate()
              .executeTakeFirst();
            if (before === undefined) return false;
            if (before.avatar_key !== image.key) {
              await trx
                .updateTable('suppliers')
                .set({
                  avatar_key: image.key,
                  avatar_w: image.width,
                  avatar_h: image.height,
                  avatar_thumbhash: image.thumbhash,
                })
                .where('id', '=', job.supplier_id)
                .execute();
              await audit(trx, 'image_processed', 'suppliers', job.supplier_id, {
                upload_key: job.upload_key,
                avatar_key: [before.avatar_key, image.key],
              });
            }
            return true;
          }),
        fail: (message) =>
          audit(db, 'image_failed', 'suppliers', job.supplier_id, {
            upload_key: job.upload_key,
            error: message,
          }),
      };
    }

    case 'category_image':
    case 'tile_image': {
      const table = job.target === 'category_image' ? 'categories' : 'tiles';
      const id = job.target === 'category_image' ? job.category_id : job.tile_id;
      const exists = await db
        .selectFrom(table)
        .select('id')
        .where('id', '=', id)
        .executeTakeFirst();
      if (exists === undefined) return { skip: 'target_missing' };
      return {
        uploadKey: job.upload_key,
        presets: WARMUP_PRESETS[job.target],
        apply: (image) =>
          db.transaction().execute(async (trx) => {
            const { rows } = await sql<{ image_key: string | null }>`
              SELECT image_key FROM ${sql.table(table)} WHERE id = ${id} FOR UPDATE
            `.execute(trx);
            const before = rows[0];
            if (before === undefined) return false;
            if (before.image_key !== image.key) {
              await sql`UPDATE ${sql.table(table)} SET image_key = ${image.key} WHERE id = ${id}`.execute(
                trx,
              );
              await audit(trx, 'image_processed', table, id, {
                upload_key: job.upload_key,
                image_key: [before.image_key, image.key],
              });
            }
            return true;
          }),
        fail: (message) =>
          audit(db, 'image_failed', table, id, { upload_key: job.upload_key, error: message }),
      };
    }
  }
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

/** Выполняет задачу. Временные ошибки пробрасываются — pg-boss повторит задачу. */
export async function runImagesProcess(
  ctx: ImagesProcessContext,
  data: unknown,
  attempt: JobAttempt,
): Promise<ImagesProcessOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'images.process: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job', message: 'неверные данные задачи' };
  }
  const job = parsed.data;
  const log = ctx.logger.child({ target: job.target });

  const target = await resolveTarget(ctx.db, job);
  if ('skip' in target) {
    log.info({ job, reason: target.skip }, 'images.process: цель не ждёт обработки, пропуск');
    return { status: 'skipped', reason: target.skip };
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

    let warmed = 0;
    if (ctx.warmup !== undefined) {
      const result = await warmImgcache({
        imgcacheUrl: ctx.warmup.imgcacheUrl,
        paths: ctx.warmup.signer.warmupUrls(image.key, target.presets),
        logger: log,
        ...(attempt.signal === undefined ? {} : { signal: attempt.signal }),
        ...(ctx.warmup.timeoutMs === undefined ? {} : { timeoutMs: ctx.warmup.timeoutMs }),
      });
      warmed = result.ok;
    }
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
