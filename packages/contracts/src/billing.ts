// Оплата в Mini App (PLAN §6.2, §8.3; этап 5.2): данные для чека и согласия перед первой
// оплатой картой — форма в шторке оплаты [решение 11]. Email собираем формой на API в РФ, а не
// сообщением в чат: первичный сбор ПД за рубежом запрещён (§8.3 п. 1, 152-ФЗ).
import { z } from 'zod';
import { sessionErrorResponses } from './errors.ts';
import { paywallSchema } from './paywall.ts';
import { defineRoute } from './route.ts';

/**
 * Подписи у галочек формы (§8.3 п. 1): sha256 подписи пишется в `consents.text_sha256` — видно,
 * с каким текстом человек согласился. Галочки без предзаполнения: акцепт оферты и согласие на
 * автоплатёж — одно явное действие, согласие на обработку ПД — отдельное (ст. 9 152-ФЗ).
 * Ссылки на документы шторка ставит рядом. Наши заглушки до текстов заказчика [уточнить у юриста].
 */
export const CHECKOUT_CONSENT_TEXTS = {
  offer_autopay:
    'Принимаю условия публичной оферты и соглашаюсь на ежемесячное автоматическое списание оплаты подписки по условиям автоплатежей',
  pd_processing: 'Даю согласие на обработку персональных данных',
} as const;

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
