import type {
  CreatedPayment,
  CreatePaymentInput,
  PaymentProvider,
  RefundInput,
  RemotePayment,
} from '@tema/platform';
import type { YooKassaClient } from './client.ts';
import { kopecksToValue } from './money.ts';
import { buildReceipt, type ReceiptSettings } from './receipt.ts';
import { toRemotePayment } from './remote.ts';

// ЮKassa как `PaymentProvider` (@tema/platform, PLAN §4.1): первая оплата со ссылкой (redirect
// и сохранение способа), автосписание по сохранённому способу, статус, возврат. Отключение
// автопродления у ЮKassa — только запрет в нашей БД (§8.3), удалённого вызова нет.

export interface YooKassaProviderOptions {
  readonly client: YooKassaClient;
  readonly receipt: ReceiptSettings;
}

/** `metadata` во всех платежах, включая продления (§8.3 п. 2): строки, как их хранит ЮKassa. */
function metadataOf(input: CreatePaymentInput): Record<string, string> {
  return {
    payment_row_id: input.metadata.paymentRowId,
    ...(input.metadata.subscriptionId === null
      ? {}
      : { subscription_id: input.metadata.subscriptionId }),
    kind: input.metadata.kind,
    period_no: String(input.metadata.periodNo),
  };
}

export function yookassaProvider(options: YooKassaProviderOptions): PaymentProvider {
  const { client } = options;
  return {
    id: 'yookassa',

    async createPayment(input): Promise<CreatedPayment> {
      if (input.amount.currency !== 'RUB') throw new RangeError('ЮKassa принимает только RUB');
      const autopay = input.paymentMethodId !== undefined;
      if (!autopay && input.returnUrl === undefined) {
        throw new Error('ЮKassa: первой оплате нужен return_url');
      }
      const payment = await client.createPayment(
        {
          amount: { value: kopecksToValue(input.amount.amount), currency: 'RUB' },
          capture: true,
          description: input.description,
          metadata: metadataOf(input),
          ...(autopay
            ? { payment_method_id: input.paymentMethodId }
            : {
                // PLAN §19 п. 60: в форме ЮKassa только карта, без выбора других способов.
                // https://yookassa.ru/developers/payment-acceptance/integration-scenarios/manual-integration/bank-card
                payment_method_data: { type: 'bank_card' },
                save_payment_method: input.savePaymentMethod,
                confirmation: { type: 'redirect', return_url: input.returnUrl ?? '' },
              }),
          ...(input.receiptEmail === undefined
            ? {}
            : {
                receipt: buildReceipt(
                  {
                    email: input.receiptEmail,
                    description: input.description,
                    amountKopecks: input.amount.amount,
                  },
                  options.receipt,
                ),
              }),
        },
        input.idempotenceKey,
      );
      return {
        payment: toRemotePayment(payment),
        confirmationUrl: payment.confirmation?.confirmation_url ?? null,
      };
    },

    async getPayment(providerPaymentId): Promise<RemotePayment> {
      return toRemotePayment(await client.getPayment(providerPaymentId));
    },

    async refund(input: RefundInput) {
      const refund = await client.createRefund(
        {
          payment_id: input.providerPaymentId,
          amount: { value: kopecksToValue(input.amount.amount), currency: 'RUB' },
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.receiptEmail === undefined
            ? {}
            : {
                receipt: buildReceipt(
                  {
                    email: input.receiptEmail,
                    description: input.description ?? 'Возврат оплаты подписки',
                    amountKopecks: input.amount.amount,
                  },
                  options.receipt,
                ),
              }),
        },
        input.idempotenceKey,
      );
      return { providerRefundId: refund.id, status: refund.status };
    },

    async cancelAutoRenew() {
      // Удалить сохранённый способ в ЮKassa нельзя: запрет — `payment_methods.status` (§8.3).
    },
  };
}
