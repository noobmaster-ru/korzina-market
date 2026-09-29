import { z } from 'zod';
import { idParamsSchema, isoDateTimeSchema, uuidSchema } from '../common.ts';
import { defineRoute } from '../route.ts';
import { ADMIN_ONLY, adminErrorResponses } from './common.ts';

// Оплата пользователя в админке (PLAN §11: «видно статус доступа, платежи и согласия; ручные
// действия — вернуть платёж — пишутся в аудит»; этап 5.2). Только роль admin [уточнить].
// Суммы — в минимальных единицах валюты: копейки у RUB, звёзды у XTR (§9).

const providerSchema = z.enum(['yookassa', 'stars']);
const currencySchema = z.enum(['RUB', 'XTR']);

export const adminSubscriptionSchema = z.object({
  id: uuidSchema,
  provider: providerSchema,
  status: z.enum(['active', 'past_due', 'expired']),
  auto_renew: z.boolean(),
  current_period_start: isoDateTimeSchema,
  current_period_end: isoDateTimeSchema,
  next_charge_at: isoDateTimeSchema.nullable(),
  grace_until: isoDateTimeSchema.nullable(),
  expired_at: isoDateTimeSchema.nullable(),
  price_amount: z.int(),
  price_currency: currencySchema,
  period_no: z.int(),
  /** Маска сохранённой карты ЮKassa; на экранах Mini App её нет (§6.2). */
  card: z
    .object({
      first6: z.string().nullable(),
      last4: z.string().nullable(),
      type: z.string().nullable(),
      status: z.enum(['active', 'revoked_by_user', 'invalid']),
    })
    .nullable(),
  created_at: isoDateTimeSchema,
});
export type AdminSubscription = z.infer<typeof adminSubscriptionSchema>;

export const adminRefundSchema = z.object({
  id: uuidSchema,
  amount: z.int(),
  status: z.enum(['pending', 'succeeded', 'canceled']),
  reason: z.enum(['duplicate', 'admin', 'external']),
  /** Кто вернул из админки. */
  admin_email: z.string().nullable(),
  created_at: isoDateTimeSchema,
});
export type AdminRefund = z.infer<typeof adminRefundSchema>;

export const adminPaymentSchema = z.object({
  id: uuidSchema,
  provider: providerSchema,
  provider_payment_id: z.string().nullable(),
  kind: z.enum(['initial', 'renewal', 'manual']),
  amount: z.int(),
  currency: currencySchema,
  status: z.enum([
    'creating',
    'pending',
    'pre_checkout',
    'succeeded',
    'canceled',
    'duplicate',
    'refunded',
  ]),
  subscription_id: uuidSchema.nullable(),
  period_start: isoDateTimeSchema.nullable(),
  period_end: isoDateTimeSchema.nullable(),
  paid_at: isoDateTimeSchema.nullable(),
  cancellation_reason: z.string().nullable(),
  created_at: isoDateTimeSchema,
  refunds: z.array(adminRefundSchema),
  /**
   * Сколько ещё можно вернуть: сумма минус возвраты, кроме отменённых. 0 — нельзя (не оплачен,
   * уже возвращён). Stars — только целиком: вся сумма или 0 (этап 5.4).
   */
  refundable: z.int().nonnegative(),
});
export type AdminPayment = z.infer<typeof adminPaymentSchema>;

export const adminConsentSchema = z.object({
  id: uuidSchema,
  type: z.enum(['offer', 'autopay', 'pd_processing']),
  document: z.object({ type: z.string(), version: z.string(), title: z.string() }),
  channel: z.enum(['miniapp', 'bot']),
  created_at: isoDateTimeSchema,
});
export type AdminConsent = z.infer<typeof adminConsentSchema>;

export const adminUserBillingSchema = z.object({
  subscriptions: z.array(adminSubscriptionSchema),
  /** Новые сначала. */
  payments: z.array(adminPaymentSchema),
  consents: z.array(adminConsentSchema),
});
export type AdminUserBilling = z.infer<typeof adminUserBillingSchema>;

const R = { auth: 'admin', adminRoles: ADMIN_ONLY, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminUserBillingRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/users/:id/billing',
  schema: { params: idParamsSchema, response: { 200: adminUserBillingSchema, ...E } },
});

export const adminPaymentRefundBodySchema = z.object({
  /** Сколько вернуть в копейках; нет — весь остаток (`refundable`). */
  amount: z.int().positive().optional(),
});

/**
 * Вернуть платёж (§8.3 п. 9): строка `refunds` и задача worker `billing.refund`, запись в аудит.
 * Полный возврат оплаты за период откатывает подписку к началу периода и выключает автопродление.
 */
export const adminPaymentRefundRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/payments/:id/refund',
  schema: {
    params: idParamsSchema,
    body: adminPaymentRefundBodySchema,
    response: { 202: z.object({ refund: adminRefundSchema }), ...E },
  },
});
