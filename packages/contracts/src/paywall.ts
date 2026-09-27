import { z } from 'zod';
import { kopecksSchema } from './common.ts';

// Данные шторки оплаты [решение 11]: приходят в bootstrap (кнопка «Оформить подписку» в
// SubscribeCard, 9326) и в ответе 402 маршрутов с `requiresAccess` (§6.2, правило paywall 5).

/** Способы оплаты (§8.2): ЮKassa («Оплата РФ картой») и Telegram Stars. */
export const PAYMENT_METHODS = ['yookassa', 'stars'] as const;
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/** Действующий тариф (`plans`, §8.1). */
export const planSchema = z.object({
  /** «Подписка {BRAND}» [9305]; `{BRAND}` подставляет сервер, когда бренд будет известен. */
  title: z.string(),
  /** «/мес» [9305]. */
  period_label: z.string(),
  /** Копейки: 49900 = «499 ₽» [решение 6]. */
  price_rub: kopecksSchema,
  /** Звёзды: 299 ⭐ (§8.1). */
  price_xtr: z.int().positive(),
  period_days: z.int().positive(),
  trial_days: z.int().nonnegative(),
});
export type PlanDto = z.infer<typeof planSchema>;

export const paywallSchema = z.object({
  plan: planSchema,
  /**
   * Включённые в Mini App способы оплаты, в порядке показа кнопок: `yookassa` при
   * `app_settings.yookassa_enabled_in_miniapp`, `stars` при `stars_enabled` (§8.2).
   * Пустой список — оплата временно выключена.
   */
  methods: z.array(paymentMethodSchema),
  /**
   * Нужен ли шаг формы email и согласий перед «Оплата РФ картой» (§8.3 п. 1, [закон]):
   * у пользователя нет email для чека (с этапа 5 — или нет действующих согласий).
   */
  email_form_required: z.boolean(),
});
export type Paywall = z.infer<typeof paywallSchema>;

/**
 * Ответ 402: единый формат ошибки с кодом `payment_required` и данными шторки оплаты.
 * Контакты, список и страница поставщика, ассортимент, избранные поставщики (§6.2).
 */
export const paymentRequiredResponseSchema = z.object({
  error: z.object({
    code: z.literal('payment_required'),
    message: z.string(),
  }),
  paywall: paywallSchema,
});
export type PaymentRequiredResponse = z.infer<typeof paymentRequiredResponseSchema>;
