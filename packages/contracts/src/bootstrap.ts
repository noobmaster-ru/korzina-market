import { z } from 'zod';
import { sessionTokenSchema } from './auth.ts';
import { catalogSchema } from './catalog.ts';
import {
  accessStateSchema,
  currencySchema,
  isoDateSchema,
  isoDateTimeSchema,
  platformSchema,
  uuidSchema,
} from './common.ts';
import { errorResponseSchema } from './errors.ts';
import { favoriteCountsSchema } from './favorites.ts';
import { photoSchema } from './images.ts';
import { paywallSchema } from './paywall.ts';
import { defineRoute } from './route.ts';

export const sessionSchema = z.object({
  token: sessionTokenSchema,
  /** Ориентир для клиента: TTL скользящий (24 ч, §6.1), на 401 клиент просто повторяет bootstrap. */
  expires_at: isoDateTimeSchema,
});

/**
 * Данные `user_identities` той платформы, через которую пришёл пользователь (§4.1).
 * `external_id` клиенту не отдаём: интерфейсу он не нужен.
 */
export const identitySchema = z.object({
  platform: platformSchema,
  username: z.string().nullable(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  language_code: z.string().nullable(),
  /**
   * Фото профиля платформы (§5.4 «Аватар»): worker берёт его через Bot API и кладёт в S3, пресет
   * `avatar` 60×60. `null` — фото нет (или ещё не загружено): в «Профиле» пустая заглушка
   * (решение заказчика 28.09.2026).
   */
  avatar: photoSchema.nullable(),
});

export const bootstrapUserSchema = z.object({
  id: z.uuid(),
  currency: currencySchema,
  identity: identitySchema,
});

/**
 * Доступ (§8.1), считается `resolveAccess` из @tema/domain: триал и подписки (этап 5.1).
 * `until` — когда доступ закончится на самом деле, у подписки с автопродлением — с запасом на
 * продление (`endsAt`); по нему клиент сверяет доступ с часами. Даты для экранов («Доступ
 * активен до», «Осталось») — `/v1/billing` (этап 5.6). `until: null` — доступа нет.
 */
export const accessSchema = z.object({
  state: accessStateSchema,
  until: isoDateTimeSchema.nullable(),
  /** Триал был начат (первый /start, [решение 7]); `null` — не начинался. */
  trial: z
    .object({
      started_at: isoDateTimeSchema,
      ends_at: isoDateTimeSchema,
    })
    .nullable(),
});
export type AccessDto = z.infer<typeof accessSchema>;

/**
 * Счётчики и наборы id избранного (§6.1 п. 2): клиент сам отмечает сердца в общих
 * кэшированных списках. Без доступа `supplier_ids` пуст и `suppliers = 0` (правило paywall 1).
 */
export const favoritesSummarySchema = favoriteCountsSchema.extend({
  product_ids: z.array(uuidSchema),
  supplier_ids: z.array(uuidSchema),
});
export type FavoritesSummary = z.infer<typeof favoritesSummarySchema>;

/**
 * Курс для «1 ₽ = 5,94 ₸» [9296] (§8.5): ₸ за 1 ₽ с наценкой `kzt_markup_percent` уже
 * применённой. Фронт умножает сам и округляет тенге до целых (`kopecksToKzt` из @tema/domain).
 * `null` — курс ещё ни разу не получен (переключатель KZT тогда недоступен [уточнить]).
 */
export const fxSchema = z.object({
  kzt_per_rub: z.number().positive(),
  /** Дата курса по источнику (ЦБ РФ; фолбэк — Нацбанк РК). */
  date: isoDateSchema,
});
export type FxDto = z.infer<typeof fxSchema>;

/**
 * Ответ `GET /api/v1/bootstrap` (§6.1 п. 2) — всё для старта одним RTT:
 * - `bot_started` = `user_identities.bot_started_at IS NOT NULL`;
 * - `allows_write_to_pm` = `user_identities.allows_write_to_pm`;
 * - `access` — §8.1; `favorites` — §6.1 п. 2; `catalog` — плитки и дерево категорий с
 *   версией (§6.4); `fx` — §8.5; `payments` — данные шторки оплаты [решение 11]: тариф,
 *   включённые способы (§8.2), нужна ли форма email.
 */
export const bootstrapResponseSchema = z.object({
  features: z.object({ marketplace_search: z.boolean() }).optional(),
  session: sessionSchema,
  user: bootstrapUserSchema,
  bot_started: z.boolean(),
  allows_write_to_pm: z.boolean(),
  access: accessSchema,
  favorites: favoritesSummarySchema,
  catalog: catalogSchema,
  fx: fxSchema.nullable(),
  payments: paywallSchema,
});

export type BootstrapResponse = z.infer<typeof bootstrapResponseSchema>;

export const bootstrapRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/bootstrap',
  auth: 'init_data',
  requiresAccess: false,
  schema: {
    response: {
      200: bootstrapResponseSchema,
      // unauthorized (нет заголовка), init_data_invalid, init_data_expired
      401: errorResponseSchema,
      // rate_limited + Retry-After: лимит на проверенную личность платформы (§6.4).
      429: errorResponseSchema,
      500: errorResponseSchema,
    },
  },
});
