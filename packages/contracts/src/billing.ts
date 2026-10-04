// Оплата в Mini App (PLAN §6.2, §8.3, §8.4; этапы 5.2–5.4): данные для чека и согласия перед
// первой оплатой картой — форма в шторке оплаты [решение 11]. Email собираем формой на API в РФ,
// а не сообщением в чат: первичный сбор ПД за рубежом запрещён (§8.3 п. 1, 152-ФЗ). Звёзды —
// счёт-подписка Telegram (`invoice.openUrl`).
import { z } from 'zod';
import { accessStateSchema, isoDateTimeSchema } from './common.ts';
import { errorResponseSchema, sessionErrorResponses } from './errors.ts';
import { paywallSchema, planSchema } from './paywall.ts';
import { defineRoute } from './route.ts';

export { AUTORENEW_CONSENT_TEXT, CHECKOUT_CONSENT_TEXTS } from './consent-texts.ts';

/** Длина адреса по RFC 5321. */
const EMAIL_MAX_LENGTH = 254;

export const checkoutDataBodySchema = z.object({
  /** Email для чека (54-ФЗ): «Чеки от ЮKassa» уходят только на email. */
  email: z.string().trim().toLowerCase().max(EMAIL_MAX_LENGTH).pipe(z.email()),
  /** Галочка «оферта и автоплатёж» — только явное `true`. */
  accept_offer_autopay: z.literal(true),
  /** Галочка «обработка ПД» — только явное `true`. */
  accept_pd_processing: z.literal(true),
});
export type CheckoutDataBody = z.infer<typeof checkoutDataBodySchema>;

/**
 * `POST /v1/billing/checkout-data` (§6.2): email и согласия. Ответ — данные шторки оплаты
 * заново (`email_form_required` станет `false`). Доступ не нужен: форма — перед оплатой.
 */
export const checkoutDataRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/billing/checkout-data',
  auth: 'session',
  requiresAccess: false,
  schema: {
    body: checkoutDataBodySchema,
    response: { 200: paywallSchema, ...sessionErrorResponses },
  },
});

/**
 * Итог запроса ссылки на оплату картой (§6.2 «Шторка оплаты», §8.3 п. 3):
 * - `ready` — `url` редиректора `/pay/checkout?t=…` (одноразовый токен); шторка держит его
 *   заранее и открывает синхронно по тапу — окно жеста у `openLink` (§5.2);
 * - `form_required` — нет email или согласий: сначала форма (`checkout-data`);
 * - `already_subscribed` — есть подписка с автопродлением: вторая оплата была бы дублем (§7.2);
 * - `unavailable` — оплата картой в Mini App выключена флагом (§8.2) или не настроена.
 */
export const checkoutResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ready'),
    /** Путь на том же origin: `/pay/checkout?t=…`. */
    url: z.string().startsWith('/pay/checkout?t='),
    /** Когда токен перестанет действовать: шторка возьмёт новый заранее. */
    expires_at: z.iso.datetime({ offset: true }),
  }),
  z.object({ status: z.literal('form_required') }),
  z.object({ status: z.literal('already_subscribed') }),
  z.object({ status: z.literal('unavailable') }),
]);
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/** `POST /v1/billing/checkout`: ссылка на оплату картой для шторки (платёж создаст `/pay`). */
export const checkoutRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/billing/checkout',
  auth: 'session',
  requiresAccess: false,
  schema: {
    response: { 200: checkoutResponseSchema, ...sessionErrorResponses },
  },
});

/**
 * Счёт Stars для шторки оплаты (§6.2 «Шторка оплаты», §8.4 п. 1):
 * - `ready` — ссылка `createInvoiceLink` (подписка на 30 дней, цена тарифа в звёздах) для
 *   `invoice.openUrl`; исход оплаты шторка узнаёт из статуса открытия и повторного bootstrap;
 * - `already_subscribed` — есть подписка с автопродлением: вторая была бы конфликтом (§8.1);
 * - `unavailable` — оплата звёздами выключена флагом (§8.2) или Bot API не настроен.
 * Сбой Bot API — 500: шторка предложит повторить.
 */
export const starsInvoiceResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ready'),
    /** `https://t.me/$…` — ссылка на счёт. */
    url: z.url({ protocol: /^https$/ }),
  }),
  z.object({ status: z.literal('already_subscribed') }),
  z.object({ status: z.literal('unavailable') }),
]);
export type StarsInvoiceResponse = z.infer<typeof starsInvoiceResponseSchema>;

/** `POST /v1/billing/stars/invoice`: счёт Stars для шторки. Доступ не нужен — это его оплата. */
export const starsInvoiceRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/billing/stars/invoice',
  auth: 'session',
  requiresAccess: false,
  schema: {
    response: { 200: starsInvoiceResponseSchema, ...sessionErrorResponses },
  },
});

/**
 * Статус подписки для экрана «Настройки» [9305, 9327] (§6.2 `/v1/billing`). Считает та же
 * функция, что статус в боте (B2) — `billingStatus` (@tema/domain): те же даты, `days_left` через
 * floor. Даты — по концу оплаченного периода, без запаса на продление.
 */
export const autorenewTermsSchema = z.object({
  amount: z.int().positive(),
  period_days: z.int().positive(),
  next_charge_at: isoDateTimeSchema,
  document_id: z.uuid(),
  /** Снимок последнего отказа: старое подтверждение не отменяет более новый отказ. */
  revocation_id: z.uuid().nullable(),
});
export type AutorenewTerms = z.infer<typeof autorenewTermsSchema>;

export const billingStatusSchema = z.object({
  /** Действующий тариф: «Подписка Корзина», «/мес», цены. */
  plan: planSchema,
  /** `paid` → «Оплачен» [9305], `inactive` → «Неактивен» [9327], `trial`, `past_due` [уточнить]. */
  status: accessStateSchema,
  /** «Доступ активен до»; `null` — «Нет активного периода» [9327]. */
  access_until: isoDateTimeSchema.nullable(),
  /** «Осталось», целых дней. */
  days_left: z.int().nonnegative(),
  /** «Автопродление — Включено / Выключено». */
  auto_renew: z.boolean(),
  /** «Следующее списание» — дата и сумма; без автопродления — `null` («Не запланировано»). */
  next_charge_at: isoDateTimeSchema.nullable(),
  next_charge_amount: z
    .object({ amount: z.int().positive(), currency: z.enum(['RUB', 'XTR']) })
    .nullable(),
  provider: z.enum(['yookassa', 'stars']).nullable(),
  /** Подписка, которой управляет экран: включение относится только к ней. */
  subscription_id: z.uuid().nullable(),
  /** Оплаченный период ещё действует и сохранённая карта подходит для возобновления. */
  can_enable_autorenew: z.boolean(),
  /** Зафиксированные условия подписки, а не текущая цена тарифа. */
  renewal_terms: autorenewTermsSchema.nullable(),
  /** Маска карты ЮKassa — в подтверждении возобновления (§19 п. 65). */
  card: z.object({ last4: z.string().nullable(), type: z.string().nullable() }).nullable(),
});
export type BillingStatusDto = z.infer<typeof billingStatusSchema>;

/** `GET /v1/billing` (§6.2): всё для «Настроек». Доступ не нужен — экран есть и без доступа [9327]. */
export const billingRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/billing',
  auth: 'session',
  requiresAccess: false,
  schema: { response: { 200: billingStatusSchema, ...sessionErrorResponses } },
});

/**
 * `POST /v1/billing/autorenew` — «Отменить подписку» [9305]: отказ от автосписаний по 376-ФЗ
 * [закон]. Включение — только с новым явным согласием и действующей оплаченной подпиской
 * (PLAN §19 п. 65), без создания платежа. ЮKassa при выключении —
 * автопродление выключено, способ оплаты `revoked_by_user`, запись в `consent_revocations`;
 * Stars — автопродление выключено у нас и отменено у Telegram (`editUserStarSubscription`,
 * задача `stars.cancel`, этап 5.4). Доступ до конца оплаченного периода не меняется.
 */
export const autorenewRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/billing/autorenew',
  auth: 'session',
  requiresAccess: false,
  schema: {
    body: z.discriminatedUnion('enabled', [
      z.object({ enabled: z.literal(false) }),
      z.object({
        enabled: z.literal(true),
        subscription_id: z.uuid(),
        accept_autopay: z.literal(true),
        expected_terms: autorenewTermsSchema,
      }),
    ]),
    response: { 200: billingStatusSchema, 409: errorResponseSchema, ...sessionErrorResponses },
  },
});
