// Очереди pg-boss (PLAN §10) и формы их данных. Лежат в @tema/db, потому что его импортируют
// и тот, кто ставит задачу (apps/api), и тот, кто её выполняет (apps/worker): задача ставится
// в той же БД, часто в той же транзакции, что и запись (§3, pg-boss).
// Здесь только имена и TS-формы; валидация данных задачи (zod) — у обработчика в worker.

/** Имена очередей pg-boss. Остальные (§10) добавляются вместе со своими этапами. */
export const JOB_QUEUES = {
  /** sharp (EXIF, ≤ 2048 px), sha256-ключ, ThumbHash, прогрев пресетов imgproxy (§10, этап 1.2). */
  imagesProcess: 'images.process',
  /** Курс KZT раз в час: ЦБ РФ, фолбэк Нацбанк РК (§8.5, этап 1.5). */
  fxFetch: 'fx.fetch',
  /** Фото пользователя из Telegram → S3: первый вход и раз в неделю (§5.4, §10, этап 3.7). */
  avatarsFetch: 'avatars.fetch',
  /** Прежние фото пользователей — из S3, если на них больше никто не ссылается (§5.4, §10). */
  avatarsCleanup: 'avatars.cleanup',
  /**
   * Профиль бота в Telegram: описание, короткое описание, команды, кнопка меню (§5.2, §7.1,
   * этап 4.1). Worker ставит задачу при старте и раз в сутки, admin API — после правки профиля.
   */
  botProfileSync: 'bot.profile_sync',
} as const;

export type JobQueue = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

/**
 * Данные `images.process`. `upload_key` — ключ загрузки админки в S3 (Uppy, §11).
 * - `product_image`: строка `product_images` уже создана в статусе `pending` с `upload_key`;
 *   обработчик заполняет `s3_key`, размеры, ThumbHash и ставит `ready` (или `failed` + `error`).
 * - `supplier_avatar`, `category_image`, `tile_image`, `bot_banner`: своей строки у картинки нет.
 *   CatalogWriter (баннер бота — admin API, apps/api/src/admin/bot.ts) ставит ожидаемую загрузку
 *   (`suppliers.avatar_upload_key`, `categories.image_upload_key`, `tiles.image_upload_key`,
 *   `bot_assets.upload_key`) в той же транзакции, что и задачу, и обнуляет её при удалении
 *   картинки (миграции 20260927100300, 20260929110000). Worker пишет результат, только если
 *   `upload_key` задачи совпадает с этим ключом (под FOR UPDATE), и обнуляет его после записи
 *   или окончательной ошибки: старая задача не перезапишет более новую или удалённую картинку.
 * - `product_hot`: товар стал Hot — прогреть пресет `hot` у готовых фото, без повторной
 *   обработки. Ставит CatalogWriter при переходе `is_hot` false → true (§5.4, 9326).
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
  | { readonly target: 'tile_image'; readonly tile_id: string; readonly upload_key: string }
  /** Баннер сообщения бота (`bot_assets.key`, §12.8): ожидаемая загрузка — `bot_assets.upload_key`. */
  | { readonly target: 'bot_banner'; readonly banner: string; readonly upload_key: string }
  /** Товар стал Hot: прогреть пресет `hot` у готовых фото, без повторной обработки. */
  | { readonly target: 'product_hot'; readonly product_id: string };

/** `fx.fetch` без данных: запускается по расписанию (`boss.schedule`, раз в час). */
export type FxFetchJob = Record<string, never>;

/**
 * Данные `avatars.fetch`: identity пользователя (`user_identities.id`). Ставит bootstrap, если
 * фото ещё не проверяли или проверяли больше недели назад; worker спрашивает Telegram
 * (`getUserProfilePhotos`), кладёт фото в S3 и пишет `avatar_*`, а без фото — очищает их.
 */
export interface AvatarsFetchJob {
  readonly identity_id: string;
}

/**
 * `avatars.cleanup` без данных: запускается по расписанию и разбирает таблицу `avatar_cleanup`
 * (ключи ставит триггер БД, когда строка перестаёт ссылаться на фото; миграция 20260928100000).
 */
export type AvatarsCleanupJob = Record<string, never>;

/**
 * `bot.profile_sync` без данных: профиль собирается из текущих текстов бота, каталога и
 * MINIAPP_URL worker. Одна задача в очереди и одна в работе (политика `stately`): правки подряд
 * не множат запросы к Telegram.
 */
export type BotProfileSyncJob = Record<string, never>;
