import type { RemotePayment, RemotePaymentStatus } from '@tema/platform';
import { valueToKopecks } from './money.ts';
import type { YooPayment } from './schemas.ts';

// Платёж ЮKassa → `RemotePayment` (@tema/platform), вход `applyPayment` (PLAN §8.3 п. 5).

const STATUS: Record<YooPayment['status'], RemotePaymentStatus> = {
  pending: 'pending',
  // У нас `capture: true` — подтверждение не нужно; на всякий случай это «ещё не оплачен».
  waiting_for_capture: 'pending',
  succeeded: 'succeeded',
  canceled: 'canceled',
};

function toInt(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  return Number(value);
}

export function toRemotePayment(payment: YooPayment): RemotePayment {
  if (payment.amount.currency !== 'RUB') {
    throw new RangeError(`платёж ЮKassa ${payment.id} не в рублях: ${payment.amount.currency}`);
  }
  const method = payment.payment_method;
  return {
    provider: 'yookassa',
    providerPaymentId: payment.id,
    status: STATUS[payment.status],
    amount: { amount: valueToKopecks(payment.amount.value), currency: 'RUB' },
    paymentRowId: payment.metadata?.payment_row_id ?? null,
    paidAt:
      payment.status === 'succeeded' && payment.captured_at !== undefined
        ? new Date(payment.captured_at)
        : null,
    savedPaymentMethod:
      method?.saved === true
        ? {
            id: method.id,
            type: method.type,
            cardFirst6: method.card?.first6 ?? null,
            cardLast4: method.card?.last4 ?? null,
            cardType: method.card?.card_type ?? null,
            expiryMonth: toInt(method.card?.expiry_month),
            expiryYear: toInt(method.card?.expiry_year),
          }
        : null,
    cancellation: payment.cancellation_details ?? null,
    periodEnd: null,
    raw: payment,
  };
}
