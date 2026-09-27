import { z } from 'zod';
import { defineRoute } from '../route.ts';
import { adminErrorResponses, CATALOG_ROLES, uploadKeySchema } from './common.ts';

// Загрузка фото в S3 из админки (§11: Uppy → presigned multipart). @uppy/aws-s3 6 ходит в S3
// напрямую и просит подпись каждого запроса через `signRequest(request)`; admin-клиент
// переводит `PresignableRequest` Uppy в `operation` ниже:
//   PUT без uploadId      → put_object          POST без uploadId → create_multipart
//   PUT с partNumber      → upload_part         POST с uploadId   → complete_multipart
//   DELETE с uploadId     → abort_multipart     GET с uploadId    → list_parts
// Удаление объектов из браузера не подписываем.
//
// Ключ задаёт сервер: на put_object и create_multipart отвечает своим `key` вида
// `uploads/<uuidv7>.<расширение>` (Uppy учитывает его, дальше шлёт этот ключ). Из ключа,
// предложенного клиентом (`generateObjectKey`), сервер берёт только расширение. Остальные
// операции — только с ключами под `uploads/`. Проверка содержимого (изображение, размер) —
// в `images.process` (§10). CORS бакета должен пускать admin.<domain> [уточнить в инфраструктуре].

/** Ключ, предложенный Uppy для новой загрузки: сервер берёт только расширение. */
const proposedKeySchema = z.string().min(1).max(512);

/**
 * Предел исходника — тот же, что у `images.process` (IMAGE_MAX_UPLOAD_BYTES,
 * apps/worker/src/images/pipeline.ts): больший файл worker всё равно не прочитает.
 */
export const UPLOAD_MAX_BYTES = 32 * 1024 * 1024;

/** Минимальная часть multipart у S3 и Uppy (кроме последней) — 5 МиБ. */
export const UPLOAD_PART_MIN_BYTES = 5 * 1024 * 1024;

/** Частей multipart на один файл: `UPLOAD_MAX_BYTES` частями по 5 МиБ — 7. */
export const UPLOAD_MAX_PARTS = Math.ceil(UPLOAD_MAX_BYTES / UPLOAD_PART_MIN_BYTES);

export const uploadSignBodySchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('put_object'), key: proposedKeySchema }),
  z.object({ operation: z.literal('create_multipart'), key: proposedKeySchema }),
  z.object({
    operation: z.literal('upload_part'),
    key: uploadKeySchema,
    upload_id: z.string().min(1).max(1024),
    /**
     * 1…`UPLOAD_MAX_PARTS` (у S3 — до 10000): файл больше `UPLOAD_MAX_BYTES` не подписываем.
     * Сумму частей API проверяет ещё раз перед `complete_multipart` (apps/api admin/uploads.ts).
     */
    part_number: z
      .int()
      .min(1)
      .max(UPLOAD_MAX_PARTS, {
        error: `не больше ${UPLOAD_MAX_PARTS} частей (файл до ${UPLOAD_MAX_BYTES / 1024 / 1024} МБ)`,
      }),
  }),
  z.object({
    operation: z.literal('complete_multipart'),
    key: uploadKeySchema,
    upload_id: z.string().min(1).max(1024),
  }),
  z.object({
    operation: z.literal('abort_multipart'),
    key: uploadKeySchema,
    upload_id: z.string().min(1).max(1024),
  }),
  z.object({
    operation: z.literal('list_parts'),
    key: uploadKeySchema,
    upload_id: z.string().min(1).max(1024),
  }),
]);
export type UploadSignBody = z.infer<typeof uploadSignBodySchema>;

/** Форма `PresignedResponse` Uppy: URL, итоговый ключ, заголовки, с которыми он подписан. */
export const uploadSignResponseSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  key: uploadKeySchema,
  headers: z.record(z.string(), z.string()).optional(),
});
export type UploadSignResponse = z.infer<typeof uploadSignResponseSchema>;

export const adminUploadSignRoute = defineRoute({
  auth: 'admin',
  adminRoles: CATALOG_ROLES,
  requiresAccess: false,
  method: 'POST',
  path: '/api/admin/v1/uploads/sign',
  schema: {
    body: uploadSignBodySchema,
    response: { 200: uploadSignResponseSchema, ...adminErrorResponses },
  },
});
