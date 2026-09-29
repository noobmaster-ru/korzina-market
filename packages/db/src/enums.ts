// Допустимые значения text-колонок с CHECK. Миграции «заморожены во времени» и не импортируют
// эти константы, поэтому значения продублированы в CHECK-ах; test/schema.test.ts сверяет,
// что БД принимает ровно эти значения. kysely-codegen подставляет эти типы в src/generated/db.ts.

/** Платформа внешнего аккаунта (§4.1): сейчас только telegram, max — задел [решение 10]. */
export const PLATFORMS = ['telegram', 'max'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Валюта отображения цен в профиле (§8.5, скрин 9296). */
export const CURRENCIES = ['RUB', 'KZT'] as const;
export type Currency = (typeof CURRENCIES)[number];

/**
 * Кэш состояния доступа в `users.access_state` (§8.1), его пишет `access.recompute` (§10).
 * [уточнить] План не перечисляет значения колонки; взяты статусы `GET /v1/billing` (§6.2):
 * paid — оплаченный период, trial — триал, past_due — идут повторные списания (доступ сохраняется),
 * inactive — доступа нет (триал не начат или доступ закончился).
 */
export const ACCESS_STATES = ['inactive', 'trial', 'paid', 'past_due'] as const;
export type AccessState = (typeof ACCESS_STATES)[number];

// ─── Этап 1: каталог, настройки, админка (PLAN §9) ─────────────────────────

/** Куда ведёт плитка главной и каталога (§9 `tiles`, скрин 9294/9297). */
export const TILE_TARGET_TYPES = ['category', 'promo', 'suppliers'] as const;
export type TileTargetType = (typeof TILE_TARGET_TYPES)[number];

/**
 * Тип контакта поставщика (§9 `supplier_contacts`, §19 п. 37): telegram [скрин 9303];
 * website, vk, whatsapp, other — названы в FAQ 9307; max — задел [решение 10].
 */
export const CONTACT_TYPES = ['telegram', 'website', 'vk', 'whatsapp', 'max', 'other'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

/** Статус товара (§9 `products`): в выдаче только published. */
export const PRODUCT_STATUSES = ['draft', 'published', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** Откуда пришла запись каталога (§9): админка или будущий импорт [решение 1]. */
export const CATALOG_SOURCES = ['manual', 'import'] as const;
export type CatalogSource = (typeof CATALOG_SOURCES)[number];

/**
 * Состояние фото товара. Строка создаётся при привязке загрузки (`pending`, есть `upload_key`),
 * `images.process` (§10) заполняет `s3_key`, размеры и ThumbHash и ставит `ready`.
 * В ответы API попадают только `ready`. Колонки нет в §9 — техническая, не продуктовая.
 */
export const IMAGE_STATUSES = ['pending', 'ready', 'failed'] as const;
export type ImageStatus = (typeof IMAGE_STATUSES)[number];

/** Роли админки (§11). */
export const ADMIN_ROLES = ['admin', 'moderator'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/** Дубль оплаты (§8.3 п. 8, §19 п. 9): возврат (по умолчанию) или +период. */
export const DUPLICATE_POLICIES = ['refund', 'extend'] as const;
export type DuplicatePolicy = (typeof DUPLICATE_POLICIES)[number];

/** Источник курса (§8.5): ЦБ РФ, фолбэк — Нацбанк РК. */
export const FX_SOURCES = ['cbr', 'nbk'] as const;
export type FxSource = (typeof FX_SOURCES)[number];

// ─── Этап 4: бот (PLAN §7, §9) ─────────────────────────────────────────────

/**
 * Уведомления с учётом в `notifications_sent` (§7.2, §9): B1 — первый /start, B3 — FAQ через
 * ≈11 минут, B4 — доступ закончился, invite — ссылка в канал, B6 — успешная оплата (этап 5.1),
 * B8 — автосписание не прошло (этап 5.3); у B6 и B8 `ref` — `payments.id`. Ответы на кнопки и
 * команды без учёта: на каждое нажатие — свой ответ.
 */
export const NOTIFICATION_KINDS = ['b1', 'b3', 'b4', 'b6', 'b8', 'invite'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

// ─── Этап 5: подписки и платежи (PLAN §8, §9) ──────────────────────────────

/** Провайдер оплаты (§8.3, §8.4): ЮKassa и Telegram Stars. */
export const PAYMENT_PROVIDERS = ['yookassa', 'stars'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

/** Валюта платежа: рубли (копейки) у ЮKassa, звёзды (XTR) у Stars (§9). */
export const PAYMENT_CURRENCIES = ['RUB', 'XTR'] as const;
export type PaymentCurrency = (typeof PAYMENT_CURRENCIES)[number];

/**
 * Статус подписки (§8.1): active → past_due (идут повторные списания) → expired. Отдельного
 * `canceled` нет: отключённое автопродление — `active` с `auto_renew = false`.
 */
export const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'expired'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/**
 * Вид платежа (§9, `metadata.kind` §8.3): первая оплата подписки, автосписание, ручная оплата
 * существующей подписки (после отказа автосписания, §7.2 B8).
 */
export const PAYMENT_KINDS = ['initial', 'renewal', 'manual'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

/**
 * Статус платежа (§9): `creating` — строка записана до запроса к провайдеру (§8.3 п. 2),
 * `pending` — ждёт оплаты, `pre_checkout` — счёт Stars зарезервирован (§8.4 п. 2), `succeeded`,
 * `canceled`, `duplicate` — деньги пришли, но это дубль (§8.3 п. 8), `refunded` — возвращён.
 */
export const PAYMENT_STATUSES = [
  'creating',
  'pending',
  'pre_checkout',
  'succeeded',
  'canceled',
  'duplicate',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * Сохранённый способ оплаты ЮKassa (§8.3, «Автопродление»): `revoked_by_user` — отказ от
 * автосписаний по 376-ФЗ, `invalid` — жёсткий отказ банка. Оба — навсегда.
 */
export const PAYMENT_METHOD_STATUSES = ['active', 'revoked_by_user', 'invalid'] as const;
export type PaymentMethodStatus = (typeof PAYMENT_METHOD_STATUSES)[number];

/** Статус возврата (§8.3 п. 9, §9 `refunds`): как у возврата ЮKassa. */
export const REFUND_STATUSES = ['pending', 'succeeded', 'canceled'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/**
 * Причина возврата (§8.3 п. 8–9): `duplicate` — дубль оплаты (автоматически), `admin` — из
 * админки, `external` — сделан мимо нас (кабинет ЮKassa, возврат Stars), узнали из события.
 */
export const REFUND_REASONS = ['duplicate', 'admin', 'external'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

/** Юридические документы (§9 `legal_documents`): оферта, условия автоплатежа, политика, согласие на ПД. */
export const LEGAL_DOCUMENT_TYPES = ['offer', 'autopay_terms', 'privacy', 'pd_consent'] as const;
export type LegalDocumentType = (typeof LEGAL_DOCUMENT_TYPES)[number];

/**
 * Согласия перед первой оплатой (§8.3 п. 1): акцепт оферты и согласие на автоплатёж — одно
 * явное действие, две строки; согласие на обработку ПД — отдельное (ст. 9 152-ФЗ).
 */
export const CONSENT_TYPES = ['offer', 'autopay', 'pd_processing'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Где дано согласие: форма в Mini App (§8.3 п. 1) или бот. */
export const CONSENT_CHANNELS = ['miniapp', 'bot'] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number];

/** Отказ от автосписаний (376-ФЗ): «Отменить подписку» пользователем или админом по обращению. */
export const REVOCATION_REASONS = ['user_request', 'admin'] as const;
export type RevocationReason = (typeof REVOCATION_REASONS)[number];

export const REVOCATION_CHANNELS = ['miniapp', 'bot', 'admin'] as const;
export type RevocationChannel = (typeof REVOCATION_CHANNELS)[number];
