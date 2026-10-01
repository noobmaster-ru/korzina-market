import { z } from 'zod';
import { idParamsSchema, isoDateTimeSchema, kopecksSchema, uuidSchema } from '../common.ts';
import { defineRoute } from '../route.ts';
import {
  ADMIN_ONLY,
  adminErrorResponses,
  adminListQuerySchema,
  adminListResponseSchema,
} from './common.ts';

// Настройки (§11): флаги оплаты (§8.2), kzt_markup (§8.5), duplicate_policy (§8.3 п. 8),
// лимиты (§6.4), задержка FAQ (§10) и контакт поддержки в ответах бота (§7.2); тариф — `plans`
// (§8.1). Только роль admin [уточнить].

/** Username Telegram (5–32 символа, латиница, цифры, «_», с буквы); «@» в начале можно не писать. */
const supportUsernameSchema = z
  .string()
  .trim()
  .regex(/^@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/, {
    error: 'username Telegram: 5–32 символа — латиница, цифры и «_», начинается с буквы',
  })
  .transform((value) => value.replace(/^@/, ''));

export const adminSettingsSchema = z.object({
  yookassa_enabled_in_bot: z.boolean(),
  yookassa_enabled_in_miniapp: z.boolean(),
  /** Старое поле для совместимости; включение Stars запрещено (PLAN §19 п. 60). */
  stars_enabled: z.literal(false),
  /** Наценка на курс ЦБ в процентах: 13 = +13% (§8.5); по умолчанию 0. */
  kzt_markup_percent: z.number().min(0).max(1000),
  /** Дубль оплаты: возврат или +период (§19 п. 9). */
  duplicate_policy: z.enum(['refund', 'extend']),
  /** Общий лимит запросов на пользователя в минуту (§6.4). */
  rate_limit_per_min: z.int().positive(),
  /** Лимит поиска на пользователя в минуту (§6.4). */
  search_rate_limit_per_min: z.int().positive(),
  /** Через сколько секунд после старта триала приходит FAQ бота B3 (§10: 660). */
  faq_delay_s: z.int().nonnegative(),
  /**
   * Поддержка `{SUPPORT}` в сообщениях бота (§7.2): username без «@»; `null` — ответы без
   * контакта. Временно — username ведущего проект (решение 29.09.2026), до пилота — менеджер.
   */
  support_username: z.string().nullable(),
  /** Версия кэша каталога — только чтение, растёт при правках каталога (§6.4). */
  catalog_version: z.int().positive(),
  updated_at: isoDateTimeSchema,
});
export type AdminSettings = z.infer<typeof adminSettingsSchema>;

export const adminSettingsUpdateSchema = adminSettingsSchema
  .omit({ catalog_version: true, updated_at: true })
  .extend({
    kzt_markup_percent: z.number().min(0).max(1000).multipleOf(0.01),
    rate_limit_per_min: z.int().min(1).max(100_000),
    search_rate_limit_per_min: z.int().min(1).max(100_000),
    faq_delay_s: z.int().min(0).max(86_400),
    support_username: supportUsernameSchema.nullable(),
  })
  .partial();

export const adminPlanSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  period_label: z.string(),
  /** Копейки: 49900 = 499 ₽. */
  price_rub: kopecksSchema,
  price_xtr: z.int().positive(),
  trial_days: z.int().nonnegative(),
  period_days: z.int().positive(),
  /** Действующий тариф один (уникальный индекс): включение второго — 409. */
  is_active: z.boolean(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminPlan = z.infer<typeof adminPlanSchema>;

/**
 * Правка тарифа. Редактируются только поля из PLAN §11: `price_rub`, `price_xtr`, `trial_days`;
 * `is_active` — только как защита (выключить действующий нельзя, включить второй — 409).
 * `title`, `period_label` и `period_days` в админке только для чтения: их нет в §11, а период
 * у Stars строго 30 дней (`subscription_period=2592000`, §8.1, §8.4) — поэтому 30 дней у обоих
 * провайдеров (§19 п. 5, [уточнить]). Лишние поля тела отбрасываются, как `catalog_version`
 * у настроек.
 */
export const adminPlanUpdateSchema = z
  .object({
    price_rub: kopecksSchema.min(1),
    trial_days: z.int().min(0).max(365),
    is_active: z.boolean(),
  })
  .partial();

export const adminPlanListQuerySchema = adminListQuerySchema(['created_at'], 'created_at', {});

const R = { auth: 'admin', adminRoles: ADMIN_ONLY, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminSettingsGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/settings',
  schema: { response: { 200: adminSettingsSchema, ...E } },
});
export const adminSettingsUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/settings',
  schema: { body: adminSettingsUpdateSchema, response: { 200: adminSettingsSchema, ...E } },
});

export const adminPlanListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/plans',
  schema: {
    querystring: adminPlanListQuerySchema,
    response: { 200: adminListResponseSchema(adminPlanSchema), ...E },
  },
});
export const adminPlanGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/plans/:id',
  schema: { params: idParamsSchema, response: { 200: adminPlanSchema, ...E } },
});
export const adminPlanUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/plans/:id',
  schema: {
    params: idParamsSchema,
    body: adminPlanUpdateSchema,
    response: { 200: adminPlanSchema, ...E },
  },
});
