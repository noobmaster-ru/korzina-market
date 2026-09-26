import { z } from 'zod';
import { sessionTokenSchema } from './auth.ts';
import { currencySchema, isoDateTimeSchema, platformSchema } from './common.ts';
import { errorResponseSchema } from './errors.ts';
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
  // avatar — с загрузкой аватара ботом в S3 (§5.4 «Аватар», воркер §10); до этого инициалы.
});

export const bootstrapUserSchema = z.object({
  id: z.uuid(),
  currency: currencySchema,
  identity: identitySchema,
});

/**
 * Ответ `GET /api/v1/bootstrap` (§6.1 п. 2). Сейчас — только то, что есть в таблицах этапа 0
 * (`users`, `user_identities`):
 * - `bot_started` = `user_identities.bot_started_at IS NOT NULL`;
 * - `allows_write_to_pm` = `user_identities.allows_write_to_pm`.
 *
 * Поля §6.1, которые появятся позже, вместе со своими таблицами:
 * - `access` {state, until, trial} — этап 4.3 (`access_until`, `access.recompute`; для оплаты — этап 5);
 * - `favorites` {products, suppliers, total, product_ids, supplier_ids} — этапы 1.1 и 1.4;
 * - плитки и дерево категорий с версией — этап 1.4;
 * - курс KZT — этап 1.5 (`fx_rates`, `kzt_markup`);
 * - флаги оплаты — `app_settings` (этап 1.1), используются с этапа 5.
 */
export const bootstrapResponseSchema = z.object({
  session: sessionSchema,
  user: bootstrapUserSchema,
  bot_started: z.boolean(),
  allows_write_to_pm: z.boolean(),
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
      500: errorResponseSchema,
    },
  },
});
