import { randomBytes } from 'node:crypto';
import { adminUploadSignRoute, type UploadSignResponse } from '@tema/contracts';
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

/** Префикс исходных загрузок: lifecycle бакета чистит его, worker пишет в `images/` (§10). */
export const UPLOADS_PREFIX = 'uploads/';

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
          key = body.key;
          presign = {
            operation: 'upload_part',
            key,
            uploadId: body.upload_id,
            partNumber: body.part_number,
          };
          break;
        case 'complete_multipart':
        case 'abort_multipart':
        case 'list_parts':
          key = body.key;
          presign = { operation: body.operation, key, uploadId: body.upload_id };
          break;
      }
      const signed = await uploads.presign(presign);
      return { url: signed.url, key, headers: { ...signed.headers } };
    },
  });
};
