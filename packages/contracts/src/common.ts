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
