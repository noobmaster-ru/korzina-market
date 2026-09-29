import { z } from 'zod';

// Объекты ЮKassa API v3 (https://yookassa.ru/developers/api), только нужные поля. Объекты
// «свободные» (`looseObject`): неизвестные поля сохраняются — ответ целиком уходит в
// `payments.raw` для разбора спорных случаев (PLAN §9).

export const yooAmountSchema = z.object({ value: z.string(), currency: z.string() });
export type YooAmount = z.infer<typeof yooAmountSchema>;

const cancellationSchema = z.looseObject({ party: z.string(), reason: z.string() });

export const yooCardSchema = z.looseObject({
  first6: z.string().optional(),
  last4: z.string().optional(),
  expiry_month: z.string().optional(),
  expiry_year: z.string().optional(),
  card_type: z.string().optional(),
});

export const yooPaymentMethodSchema = z.looseObject({
  type: z.string(),
  id: z.string(),
  /** Способ сохранён для автосписаний (`save_payment_method` и согласие плательщика). */
  saved: z.boolean(),
  title: z.string().optional(),
  card: yooCardSchema.optional(),
});

export const YOO_PAYMENT_STATUSES = [
  'pending',
  'waiting_for_capture',
  'succeeded',
  'canceled',
] as const;

export const yooPaymentSchema = z.looseObject({
  id: z.string().min(1),
  status: z.enum(YOO_PAYMENT_STATUSES),
  paid: z.boolean(),
  amount: yooAmountSchema,
  created_at: z.string(),
  captured_at: z.string().optional(),
  description: z.string().optional(),
  /** Значения — строки: ЮKassa хранит metadata как строки. */
  metadata: z.record(z.string(), z.string()).optional(),
  payment_method: yooPaymentMethodSchema.optional(),
  confirmation: z
    .looseObject({ type: z.string(), confirmation_url: z.string().optional() })
    .optional(),
  cancellation_details: cancellationSchema.optional(),
  refunded_amount: yooAmountSchema.optional(),
  test: z.boolean().optional(),
});
export type YooPayment = z.infer<typeof yooPaymentSchema>;

export const yooPaymentListSchema = z.looseObject({
  type: z.literal('list'),
  items: z.array(yooPaymentSchema),
  next_cursor: z.string().optional(),
});

export const YOO_REFUND_STATUSES = ['pending', 'succeeded', 'canceled'] as const;

export const yooRefundSchema = z.looseObject({
  id: z.string().min(1),
  payment_id: z.string().min(1),
  status: z.enum(YOO_REFUND_STATUSES),
  amount: yooAmountSchema,
  created_at: z.string(),
  description: z.string().optional(),
  cancellation_details: cancellationSchema.optional(),
});
export type YooRefund = z.infer<typeof yooRefundSchema>;

/** Ошибка API: `{type: "error", code, description, parameter}`. */
export const yooErrorSchema = z.looseObject({
  type: z.literal('error'),
  id: z.string().optional(),
  code: z.string(),
  description: z.string().optional(),
  parameter: z.string().optional(),
  /** Для 429 и 202: через сколько миллисекунд повторить. */
  retry_after: z.number().optional(),
});

/** Ответ 202 на повтор с тем же Idempotence-Key: запрос ещё обрабатывается. */
export const yooProcessingSchema = z.looseObject({
  type: z.literal('processing'),
  retry_after: z.number().optional(),
});

/**
 * Уведомление (вебхук, PLAN §8.3 п. 6): `payment.succeeded`, `payment.canceled`,
 * `refund.succeeded` и др. Источник истины — не оно, а повторный GET объекта.
 */
export const yooNotificationSchema = z.looseObject({
  type: z.literal('notification'),
  event: z.string().min(1),
  object: z.looseObject({ id: z.string().min(1) }),
});
export type YooNotification = z.infer<typeof yooNotificationSchema>;
