import { z } from 'zod';

/** Валюта отображения цен, `users.currency` (§8.5, скрин 9296). */
export const currencySchema = z.enum(['RUB', 'KZT']);
export type Currency = z.infer<typeof currencySchema>;

/**
 * Платформа пользователя (§4.1). Дублирует `Platform` из `@tema/platform`: контракты грузятся
 * и во фронт, а тянуть туда серверные интерфейсы незачем.
 */
export const platformSchema = z.enum(['telegram', 'max']);
export type PlatformName = z.infer<typeof platformSchema>;

/** Даты на проводе — ISO 8601 (сервер отдаёт `Date#toISOString()`, UTC). */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** Дата без времени `YYYY-MM-DD` (например, дата курса ЦБ, §8.5). */
export const isoDateSchema = z.iso.date();

/** Идентификатор записи: uuidv7 (§9). */
export const uuidSchema = z.uuid();

/**
 * Деньги в рублях — целые КОПЕЙКИ, как в БД (§9: bigint в минимальных единицах).
 * 49900 = 499 ₽. На экране — целые рубли: `Intl.NumberFormat('ru-RU')` от `value / 100` (§8.5).
 */
export const kopecksSchema = z.int().nonnegative();

/** `:id` в пути. Не uuid — 400 `bad_request`. */
export const idParamsSchema = z.object({ id: uuidSchema });

/** Ответ действия без данных. */
export const okResponseSchema = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof okResponseSchema>;

/**
 * Состояние доступа (§8.1): `users.access_state` в @tema/db и `AccessState` в @tema/domain.
 * paid — оплаченный период; past_due — идут повторные списания (доступ сохраняется);
 * trial — триал; inactive — доступа нет.
 */
export const accessStateSchema = z.enum(['inactive', 'trial', 'paid', 'past_due']);
export type AccessStateName = z.infer<typeof accessStateSchema>;

/**
 * Пустая строка в query (`?q=`) — как отсутствие параметра. Только для схем ЗАПРОСА:
 * ответы сериализуются через `safeEncode`, и transform/preprocess там недопустимы.
 */
export function optionalQuery<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
}
