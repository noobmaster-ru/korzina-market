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
