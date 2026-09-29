import type {
  CheckoutDataBody,
  CheckoutResponse,
  Paywall,
  StarsInvoiceResponse,
} from '@tema/contracts';
import type { ApiClient } from './client.ts';

// Оплата из шторки (PLAN §6.2 «Шторка оплаты», §8.3 п. 1 и 3, §8.4 п. 1; этап 5.5): данные для
// чека и согласия, ссылка редиректора на оплату картой, счёт Stars.

export const CHECKOUT_DATA_PATH = '/api/v1/billing/checkout-data';
export const CHECKOUT_PATH = '/api/v1/billing/checkout';
export const STARS_INVOICE_PATH = '/api/v1/billing/stars/invoice';

/** Ссылка на оплату картой: запрос ничего не создаёт (платёж — при переходе), кэшируется. */
export const checkoutQueryKey = ['billing', 'checkout'] as const;

export function requestCheckout(api: ApiClient, signal?: AbortSignal): Promise<CheckoutResponse> {
  return api.request<CheckoutResponse>(CHECKOUT_PATH, {
    method: 'POST',
    ...(signal === undefined ? {} : { signal }),
  });
}

/** Email для чека и оба согласия (галочки поставлены) — ответ: данные шторки заново. */
export function saveCheckoutData(api: ApiClient, email: string): Promise<Paywall> {
  const body: CheckoutDataBody = { email, accept_offer_autopay: true, accept_pd_processing: true };
  return api.request<Paywall>(CHECKOUT_DATA_PATH, { method: 'POST', body });
}

export function requestStarsInvoice(api: ApiClient): Promise<StarsInvoiceResponse> {
  return api.request<StarsInvoiceResponse>(STARS_INVOICE_PATH, { method: 'POST' });
}
