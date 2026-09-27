import { randomBytes } from 'node:crypto';
import {
  adminUploadSignRoute,
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_PARTS,
  type UploadSignResponse,
} from '@tema/contracts';
import type { S3PresignRequest } from '@tema/storage';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { AdminApiError } from './errors.ts';

// Подпись загрузок Uppy (PLAN §11: Uppy → presigned multipart в S3). Браузер ходит в S3 сам,
// admin API только подписывает каждый запрос (`signRequest` @uppy/aws-s3 6). Ключ новой загрузки
// назначает сервер: `uploads/<uuidv7>.<расширение>` — из предложенного клиентом ключа берётся
// только расширение (имя файла с компьютера модератора в S3 и журналы не попадает).
//
// Content-Type новой загрузки входит в подпись (по расширению): объект в S3 получает тип
// картинки, а браузер обязан прислать ровно его (Uppy берёт заголовок из ответа подписи).
// Содержимое (что это действительно картинка, размер, мегапиксели) проверяет `images.process`.
// Подписанный URL (X-Amz-Signature) уходит только в тело ответа: тела Fastify не логирует.
//
// Размер на стороне S3 (ревью безопасности этапа 1): Content-Length в подпись пока не входит
// (@uppy/aws-s3 не передаёт размер в `signRequest`, подпись заголовка — в @tema/storage), поэтому
// здесь ограничено то, что видно admin API: номер части — не больше `UPLOAD_MAX_PARTS` (схема
// тела), а `complete_multipart` подписывается, только если загруженные части вместе не больше
// `UPLOAD_MAX_BYTES`; иначе загрузка отменяется на сервере (части удаляет S3) и ответ — 400.
// Это защита от ошибки клиента, а не гарантия размера: подписанный URL части живёт 900 с, и
// после проверки часть можно перезалить тем же URL большим телом, а подпись complete к ETag
// частей не привязана. Предел держат worker (объект больше `IMAGE_MAX_UPLOAD_BYTES` — failed
// `too_large`) и lifecycle бакета (ниже); квота бакета — [уточнить] у провайдера.

/** Форматы, которые принимает `images.process` (apps/worker/src/images/pipeline.ts). */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

/**
 * Префикс исходных загрузок: worker пишет обработанные копии в `images/` (§10), а исходники
 * удаляет правило lifecycle бакета — `uploads/` старше 7 дней [уточнить], незавершённые multipart
 * старше 1 дня (применено в обоих бакетах; infra/deploy/README.md, «Бакет фото»).
 */
export const UPLOADS_PREFIX = 'uploads/';

/**
 * Пределы загрузки (32 МиБ, до 7 частей multipart) — в контракте (@tema/contracts,
 * admin/uploads.ts): номер части больше `UPLOAD_MAX_PARTS` отклоняет схема тела (400).
 */
export { UPLOAD_MAX_BYTES, UPLOAD_MAX_PARTS };

/** HTTP-статус `S3Error` из @tema/storage/s3 (поле `status`). */
function statusOf(error: Error): number | undefined {
  const status: unknown = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
}

/**
 * Presigned URL бакета → тот же путь и запрос на прокси загрузок (`config.uploadProxyBase`).
 * Подпись SigV4 сделана для хоста бакета: Caddy админки передаёт в S3 именно его в Host, а путь
 * и query (с подписью) — без изменений. Без прокси URL остаётся как есть.
 */
export function viaUploadProxy(signedUrl: string, proxyBase: string | null): string {
  if (proxyBase === null) return signedUrl;
  const url = new URL(signedUrl);
  return `${proxyBase}${url.pathname}${url.search}`;
}

/** UUIDv7 (RFC 9562): время в первых 48 битах — ключи загрузок сортируются по времени. */
export function uuidv7(now: Date): string {
  const bytes = randomBytes(16);
  const ms = now.getTime();
  // 48 бит миллисекунд: старшие 16 — делением (сдвиги в JS — только 32 бита).
  const high = Math.floor(ms / 2 ** 32);
  bytes.writeUInt16BE(high & 0xffff, 0);
  bytes.writeUInt32BE(ms >>> 0, 2);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Расширение из предложенного Uppy ключа (`generateObjectKey`) в нижнем регистре. */
export function uploadExtension(proposedKey: string): string | null {
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(proposedKey)?.[1]?.toLowerCase();
  return ext !== undefined && ext in CONTENT_TYPES ? ext : null;
}

export const adminUploadRoutes: AdminRouteModule = (app, ctx) => {
  const { uploads, now } = ctx;

  app.route({
    ...ctx.route(adminUploadSignRoute),
    handler: async (request): Promise<UploadSignResponse> => {
      if (uploads === null) {
        // Конфигурация сервера, а не ошибка модератора: S3_* не заданы (.env.example).
        throw new ApiError('internal', 'S3 для загрузок не настроен');
      }
      const body = request.body;
      let key: string;
      let presign: S3PresignRequest;
      switch (body.operation) {
        case 'put_object':
        case 'create_multipart': {
          const ext = uploadExtension(body.key);
          if (ext === null) {
            throw new AdminApiError('bad_request', 'Неподдерживаемый формат файла', {
              key: `поддерживаются: ${Object.keys(CONTENT_TYPES).join(', ')}`,
            });
          }
          key = `${UPLOADS_PREFIX}${uuidv7(now())}.${ext}`;
          presign = { operation: body.operation, key, contentType: CONTENT_TYPES[ext] };
          break;
        }
        case 'upload_part':
          // part_number ≤ UPLOAD_MAX_PARTS проверила схема тела (uploadSignBodySchema).
          key = body.key;
          presign = {
            operation: 'upload_part',
            key,
            uploadId: body.upload_id,
            partNumber: body.part_number,
          };
          break;
        case 'complete_multipart': {
          const parts = await uploads.listParts(body.key, body.upload_id).catch((err: unknown) => {
            // NoSuchUpload: загрузки с таким id нет (отменена или чужой id) — ошибка запроса.
            if (err instanceof Error && err.name === 'S3Error' && statusOf(err) === 404) {
              throw new AdminApiError('bad_request', 'Загрузка не найдена', {
                upload_id: 'загрузка не найдена',
              });
            }
            throw err;
          });
          const total = parts.reduce((sum, part) => sum + (part.size ?? 0), 0);
          if (parts.length > UPLOAD_MAX_PARTS || total > UPLOAD_MAX_BYTES) {
            // Части уже лежат в бакете: отменяем загрузку сами, не дожидаясь lifecycle.
            await uploads.abortMultipartUpload(body.key, body.upload_id);
            request.log.warn(
              { key: body.key, parts: parts.length, bytes: total },
              'uploads/sign: multipart больше предела, загрузка отменена',
            );
            throw new AdminApiError('bad_request', 'Файл слишком большой', {
              upload_id: `файл до ${UPLOAD_MAX_BYTES / 1024 / 1024} МБ`,
            });
          }
          key = body.key;
          presign = { operation: body.operation, key, uploadId: body.upload_id };
          break;
        }
        case 'abort_multipart':
        case 'list_parts':
          key = body.key;
          presign = { operation: body.operation, key, uploadId: body.upload_id };
          break;
      }
      const signed = await uploads.presign(presign);
      return {
        url: viaUploadProxy(signed.url, ctx.config.uploadProxyBase),
        key,
        headers: { ...signed.headers },
      };
    },
  });
};
