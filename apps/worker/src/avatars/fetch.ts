import type { Database, DB } from '@tema/db';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';
import type { S3Client } from '@tema/storage/s3';
import type { Kysely, Updateable } from 'kysely';
import { z } from 'zod';
import { PermanentImageError, processImage } from '../images/pipeline.ts';
import { IMAGE_CACHE_CONTROL } from '../images/process-job.ts';
import { warmImgcache } from '../images/warmup.ts';
import type { Logger } from '../logger.ts';
import { AVATAR_KEY_PREFIX, lockAvatarKey } from './storage.ts';

// `avatars.fetch` (PLAN §5.4 «Аватар», §10; решение заказчика 28.09.2026): фото профиля
// пользователя — какое стоит у него в Telegram — к нам в S3. Bot API идёт через ретранслятор
// (§13.2): `getUserProfilePhotos` → самый крупный размер → `getFile` → скачивание → тот же
// конвейер, что у загрузок админки (`processImage`: EXIF, sRGB, ключ по sha256, ThumbHash) →
// S3 (`avatars/`, storage.ts) → `user_identities.avatar_*` → прогрев пресета `avatar` (60×60).
// Фото нет или оно скрыто настройками приватности — поля аватара очищаются: в «Профиле» пусто.
// Фото не менялось (тот же `file_unique_id`) — не качаем, только отмечаем проверку.
// Прежнее фото удаляет `avatars.cleanup` (cleanup.ts): его ключ ставит в очередь триггер БД,
// как только строка перестаёт на него ссылаться.

/** Пресет аватара в «Профиле» (§5.4, infra/imgproxy/presets.conf). */
export const AVATAR_PRESET = 'avatar' satisfies ImgproxyPreset;

/** Фото профиля Telegram — до 640 px, десятки КБ; больше — не аватар. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Размер фото из `getUserProfilePhotos` (форма Bot API `PhotoSize`). */
export interface ProfilePhotoSize {
  readonly file_id: string;
  readonly file_unique_id: string;
  readonly width: number;
  readonly height: number;
}

/** Часть Bot API, нужная задаче: grammY `Api` и `fetchFile` транспорта (@tema/telegram). */
export interface TelegramPhotos {
  getUserProfilePhotos(
    userId: number,
    other: { readonly limit: number },
  ): Promise<{
    readonly total_count: number;
    readonly photos: ReadonlyArray<ReadonlyArray<ProfilePhotoSize>>;
  }>;
  getFile(fileId: string): Promise<{ readonly file_path?: string | undefined }>;
  fetchFile(filePath: string, init?: { readonly signal?: AbortSignal }): Promise<Response>;
}

export interface AvatarsFetchContext {
  readonly db: Database;
  readonly logger: Logger;
  readonly s3: S3Client;
  readonly telegram: TelegramPhotos;
  /** Прогрев пресета `avatar` в imgcache; `undefined` — без прогрева. */
  readonly warmup:
    | { readonly signer: ImgproxySigner; readonly imgcacheUrl: string; readonly timeoutMs?: number }
    | undefined;
  readonly now?: () => Date;
}

export type AvatarsFetchOutcome =
  | { readonly status: 'saved'; readonly key: string; readonly warmed: number }
  /** Фото то же — не качали. */
  | { readonly status: 'unchanged' }
  /** Фото нет (или скрыто): поля аватара очищены. */
  | { readonly status: 'none' }
  | {
      readonly status: 'skipped';
      readonly reason: 'invalid_job' | 'identity_missing' | 'not_telegram' | 'rejected';
    };

/** Данные задачи приходят из БД (их ставит API) — проверяем форму `AvatarsFetchJob`. */
const jobSchema = z.object({ identity_id: z.uuid() });

/**
 * Отказ Bot API, который повтор не исправит: 400 (пользователь недоступен боту) и 403. Ошибка
 * grammY (`GrammyError`) несёт `error_code`; сеть, 429 и 5xx — повторяем.
 */
export function isPermanentTelegramError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('error_code' in error)) return false;
  return error.error_code === 400 || error.error_code === 403;
}

/** Самый крупный размер фото: из него imgproxy сделает пресет в любой плотности. */
function largest(sizes: ReadonlyArray<ProfilePhotoSize>): ProfilePhotoSize | undefined {
  let best: ProfilePhotoSize | undefined;
  for (const size of sizes) {
    if (best === undefined || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

/** Тело ответа целиком, не больше `limit` байт. */
async function readLimited(response: Response, limit: number): Promise<Buffer> {
  const length = Number(response.headers.get('content-length') ?? Number.NaN);
  if (length > limit) {
    await response.body?.cancel();
    throw new PermanentImageError('too_large', `фото больше ${limit} байт`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  if (body.byteLength > limit) {
    throw new PermanentImageError('too_large', `фото больше ${limit} байт`);
  }
  return body;
}

/** Выполняет задачу. Временные ошибки пробрасываются — pg-boss повторит задачу. */
export async function runAvatarsFetch(
  ctx: AvatarsFetchContext,
  data: unknown,
  signal?: AbortSignal,
): Promise<AvatarsFetchOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'avatars.fetch: неверные данные задачи');
    return { status: 'skipped', reason: 'invalid_job' };
  }
  const identityId = parsed.data.identity_id;
  const log = ctx.logger.child({ identityId });
  const now = ctx.now ?? (() => new Date());

  const identity = await ctx.db
    .selectFrom('user_identities')
    .select(['platform', 'external_id', 'avatar_key', 'avatar_file_unique_id'])
    .where('id', '=', identityId)
    .executeTakeFirst();
  if (identity === undefined) return { status: 'skipped', reason: 'identity_missing' };
  // MAX — задел §4.1: там свой способ получить фото.
  if (identity.platform !== 'telegram') return { status: 'skipped', reason: 'not_telegram' };

  const checked = (values: Updateable<DB['user_identities']> = {}, db: Kysely<DB> = ctx.db) =>
    db
      .updateTable('user_identities')
      .set({ ...values, avatar_checked_at: now() })
      .where('id', '=', identityId)
      .execute();

  let photo: ProfilePhotoSize | undefined;
  try {
    const photos = await ctx.telegram.getUserProfilePhotos(identity.external_id, { limit: 1 });
    photo = photos.total_count > 0 ? largest(photos.photos[0] ?? []) : undefined;
  } catch (error) {
    if (!isPermanentTelegramError(error)) throw error;
    // Боту пользователь недоступен: прежнее фото остаётся, спросим снова через неделю.
    log.warn({ err: error }, 'avatars.fetch: Telegram отказал — фото не обновлено');
    await checked();
    return { status: 'skipped', reason: 'rejected' };
  }

  if (photo === undefined) {
    await checked({
      avatar_key: null,
      avatar_w: null,
      avatar_h: null,
      avatar_thumbhash: null,
      avatar_file_unique_id: null,
    });
    log.info('avatars.fetch: фото нет — в профиле пусто');
    return { status: 'none' };
  }
  if (identity.avatar_key !== null && identity.avatar_file_unique_id === photo.file_unique_id) {
    await checked();
    return { status: 'unchanged' };
  }

  const file = await ctx.telegram.getFile(photo.file_id);
  if (file.file_path === undefined) {
    // У фото профиля путь есть всегда; нет — сбой Bot API, повторим.
    throw new Error('avatars.fetch: getFile без file_path');
  }
  const response = await ctx.telegram.fetchFile(
    file.file_path,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`avatars.fetch: файл фото — HTTP ${response.status}`);
  }

  let image: Awaited<ReturnType<typeof processImage>>;
  try {
    image = await processImage(await readLimited(response, AVATAR_MAX_BYTES), {
      keyPrefix: AVATAR_KEY_PREFIX,
    });
  } catch (error) {
    if (!(error instanceof PermanentImageError)) throw error;
    // Файл не читается как фото: прежнее остаётся, спросим снова через неделю.
    log.warn({ err: error, reason: error.reason }, 'avatars.fetch: фото не обработано');
    await checked();
    return { status: 'skipped', reason: 'rejected' };
  }

  // Объект и ссылка на него — под блокировкой ключа (storage.ts): очистка того же фото, которое
  // сменил другой пользователь, не удалит его между записью в S3 и ссылкой из строки.
  await ctx.db.transaction().execute(async (trx) => {
    await lockAvatarKey(trx, image.key);
    await ctx.s3.putObject(image.key, image.body, {
      contentType: image.contentType,
      cacheControl: IMAGE_CACHE_CONTROL,
    });
    await checked(
      {
        avatar_key: image.key,
        avatar_w: image.width,
        avatar_h: image.height,
        avatar_thumbhash: image.thumbhash,
        avatar_file_unique_id: photo.file_unique_id,
      },
      trx,
    );
  });

  let warmed = 0;
  if (ctx.warmup !== undefined) {
    const result = await warmImgcache({
      imgcacheUrl: ctx.warmup.imgcacheUrl,
      paths: ctx.warmup.signer.warmupUrls(image.key, [AVATAR_PRESET]),
      logger: log,
      ...(signal === undefined ? {} : { signal }),
      ...(ctx.warmup.timeoutMs === undefined ? {} : { timeoutMs: ctx.warmup.timeoutMs }),
    });
    warmed = result.ok;
  }
  log.info({ key: image.key, warmed }, 'avatars.fetch: фото сохранено');
  return { status: 'saved', key: image.key, warmed };
}
