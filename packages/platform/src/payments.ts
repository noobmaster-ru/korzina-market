/**
 * ЧЕРНОВИК: сигнатуры уточняются на этапе 5 (PLAN §8). Здесь только то, что прямо следует
 * из §8.3 (ЮKassa) и §8.4 (Stars): создание платежа, получение статуса (источник истины для
 * `applyPayment`), возврат, отключение автопродления. Реализации: `packages/yookassa`,
 * `packages/telegram` (Stars). Доменная логика подписок в `packages/domain` о провайдере не знает.
 */
import type { ExternalId } from './identity.ts';

export type PaymentProviderId = 'yookassa' | 'stars';

export type PaymentKind = 'initial' | 'renewal' | 'manual';

/**
 * Сумма в минимальных единицах: копейки для RUB, целые звёзды для XTR (§9: деньги — bigint).
 * В JS — целое `number`: суммы подписки далеко от 2^53. [уточнить на этапе 5]
 */
export interface Money {
  readonly amount: number;
  readonly currency: 'RUB' | 'XTR';
}

/** `metadata` во всех платежах, включая продления (§8.3 п. 2). */
export interface PaymentMetadata {
  readonly paymentRowId: string;
  readonly subscriptionId: string | null;
  readonly kind: PaymentKind;
  readonly periodNo: number;
}

export interface CreatePaymentInput {
  readonly amount: Money;
  /** Повтор с тем же ключом при сетевой ошибке или 5xx (§8.3 п. 2.3). */
  readonly idempotenceKey: string;
  readonly description: string;
  readonly metadata: PaymentMetadata;
  /** ЮKassa: `save_payment_method` для автопродления. */
  readonly savePaymentMethod: boolean;
  /** ЮKassa: автосписание по сохранённому способу (`billing.charge_due`). */
  readonly paymentMethodId?: string;
  /** ЮKassa: email для чека по 54-ФЗ. */
  readonly receiptEmail?: string;
  /** ЮKassa: `confirmation.return_url`. */
  readonly returnUrl?: string;
  /** Stars: `subscription_period` в секундах (2592000). */
  readonly subscriptionPeriodS?: number;
}

/** `waiting_for_capture` не нужен: у нас `capture: true` (§8.3 п. 2). */
export type RemotePaymentStatus = 'pending' | 'succeeded' | 'canceled';

export interface CreatedPayment {
  /** У Stars id появляется только в `successful_payment`. */
  readonly providerPaymentId: string | null;
  /** ЮKassa — `confirmation_url`; Stars — ссылка `createInvoiceLink`. */
  readonly confirmationUrl: string | null;
  readonly status: RemotePaymentStatus;
}

export interface RemotePayment {
  readonly providerPaymentId: string;
  readonly status: RemotePaymentStatus;
  readonly amount: Money;
  /** `metadata.payment_row_id` — ключ поиска строки в `applyPayment` (§8.3 п. 5). */
  readonly paymentRowId: string | null;
  readonly paidAt: Date | null;
  readonly savedPaymentMethod: {
    readonly id: string;
    readonly cardFirst6: string | null;
    readonly cardLast4: string | null;
  } | null;
  /** Причина отмены: жёсткий или мягкий отказ автосписания (§8.3, «Автопродление»). */
  readonly cancellation: { readonly party: string; readonly reason: string } | null;
}

export interface RefundInput {
  readonly providerPaymentId: string;
  readonly amount: Money;
  readonly idempotenceKey: string;
  /** Stars: `refundStarPayment` требует id пользователя. */
  readonly payerExternalId?: ExternalId;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;
  /** ЮKassa: `GET /v3/payments/{id}`; Stars: сверка через `getStarTransactions`. */
  getPayment(providerPaymentId: string): Promise<RemotePayment>;
  refund(input: RefundInput): Promise<{
    readonly providerRefundId: string;
    readonly status: 'pending' | 'succeeded' | 'canceled';
  }>;
  /**
   * Отключение автопродления на стороне провайдера. Stars: `editUserStarSubscription(is_canceled=true)`;
   * у ЮKassa удалённого вызова нет — только запрет в нашей БД (§8.3).
   */
  cancelAutoRenew(input: {
    readonly providerRef: string;
    readonly payerExternalId?: ExternalId;
  }): Promise<void>;
}
