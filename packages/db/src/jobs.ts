// Очереди pg-boss (PLAN §10) и формы их данных. Лежат в @tema/db, потому что его импортируют
// и тот, кто ставит задачу (apps/api), и тот, кто её выполняет (apps/worker): задача ставится
// в той же БД, часто в той же транзакции, что и запись (§3, pg-boss).
// Здесь только имена и TS-формы; валидация данных задачи (zod) — у обработчика в worker.

/** Имена очередей этапа 1. Остальные (§10) добавляются вместе со своими этапами. */
export const JOB_QUEUES = {
  /** sharp (EXIF, ≤ 2048 px), sha256-ключ, ThumbHash, прогрев пресетов imgproxy (§10, этап 1.2). */
  imagesProcess: 'images.process',
  /** Курс KZT раз в час: ЦБ РФ, фолбэк Нацбанк РК (§8.5, этап 1.5). */
  fxFetch: 'fx.fetch',
} as const;

export type JobQueue = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

/**
 * Данные `images.process`. `upload_key` — ключ загрузки админки в S3 (Uppy, §11).
 * - `product_image`: строка `product_images` уже создана в статусе `pending` с `upload_key`;
 *   обработчик заполняет `s3_key`, размеры, ThumbHash и ставит `ready` (или `failed` + `error`).
 * - остальные цели: строки для «ожидающей» картинки нет, обработчик сам записывает
 *   `avatar_*` поставщика или `image_key` категории/плитки после обработки.
 * После записи — прогрев пресетов в imgcache. `app_settings.catalog_version` поднимает
 * триггер БД при COMMIT (миграция 20260927100100), вручную не нужно.
 */
export type ImagesProcessJob =
  | { readonly target: 'product_image'; readonly image_id: string }
  | {
      readonly target: 'supplier_avatar';
      readonly supplier_id: string;
      readonly upload_key: string;
    }
  | { readonly target: 'category_image'; readonly category_id: string; readonly upload_key: string }
  | { readonly target: 'tile_image'; readonly tile_id: string; readonly upload_key: string };

/** `fx.fetch` без данных: запускается по расписанию (`boss.schedule`, раз в час). */
export type FxFetchJob = Record<string, never>;
