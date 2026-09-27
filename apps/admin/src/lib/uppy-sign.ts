import type { UploadSignBody } from '@tema/contracts';

// Подпись запросов @uppy/aws-s3 6 к S3 через admin API (§11: Uppy → presigned multipart).
// Uppy зовёт `signRequest(request)` на каждый запрос к S3; admin API подписывает его по
// операции (`uploadSignBodySchema`, @tema/contracts admin/uploads.ts):
//   PUT без uploadId      → put_object          POST без uploadId → create_multipart
//   PUT с partNumber      → upload_part         POST с uploadId   → complete_multipart
//   DELETE с uploadId     → abort_multipart     GET с uploadId    → list_parts
// Удаление объекта (DELETE без uploadId) из браузера не подписываем.

/**
 * Запрос Uppy на подпись — форма `PresignableRequest` из @uppy/aws-s3 (тип не экспортируется
 * из пакета; совместимость проверяет tsc там, где функция передаётся в AwsS3).
 */
export interface PresignableRequest {
  method: 'PUT' | 'POST' | 'GET' | 'DELETE';
  key: string;
  uploadId?: string;
  partNumber?: number;
  expiresIn?: number;
}

export function toSignBody(request: PresignableRequest): UploadSignBody {
  const { method, key, uploadId, partNumber } = request;
  if (uploadId === undefined) {
    if (method === 'PUT') {
      return { operation: 'put_object', key };
    }
    if (method === 'POST') {
      return { operation: 'create_multipart', key };
    }
    throw new Error(`Загрузка: запрос ${method} без uploadId не подписывается`);
  }
  switch (method) {
    case 'PUT':
      if (partNumber === undefined) {
        throw new Error('Загрузка: PUT с uploadId без partNumber');
      }
      return { operation: 'upload_part', key, upload_id: uploadId, part_number: partNumber };
    case 'POST':
      return { operation: 'complete_multipart', key, upload_id: uploadId };
    case 'DELETE':
      return { operation: 'abort_multipart', key, upload_id: uploadId };
    case 'GET':
      return { operation: 'list_parts', key, upload_id: uploadId };
  }
}

/** Расширения, которые принимает загрузчик, по MIME-типу (проверка содержимого — `images.process`). */
const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

/**
 * Ключ, который Uppy предлагает серверу. Сервер берёт из него только расширение и назначает
 * свой `uploads/<uuidv7>.<расширение>` — имя файла с компьютера модератора ему не нужно
 * (и не попадёт в журналы API).
 */
export function proposedObjectKey(file: { name?: string; type?: string }): string {
  const fromType = file.type ? EXTENSION_BY_TYPE[file.type] : undefined;
  const fromName = /\.([A-Za-z0-9]{1,10})$/.exec(file.name ?? '')?.[1]?.toLowerCase();
  return `upload.${fromType ?? fromName ?? 'bin'}`;
}

/** Что можно выбрать в загрузчике: форматы, которые обрабатывает sharp в `images.process` (§10). */
export const ALLOWED_IMAGE_TYPES: readonly string[] = Object.keys(EXTENSION_BY_TYPE);

/** [уточнить] Предел размера исходника. По умолчанию — 20 МБ: фото с телефона укладываются. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
