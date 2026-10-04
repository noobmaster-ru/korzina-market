import { queryOptions } from '@tanstack/react-query';
import type {
  AutorenewTerms,
  BillingStatusDto,
  CheckoutDataBody,
  CheckoutResponse,
  Paywall,
} from '@tema/contracts';
import type { ApiClient } from './client.ts';

// Оплата (PLAN §6.2; этапы 5.5, 5.6): из шторки — данные для чека и согласия, ссылка редиректора
// на оплату картой; в «Настройках» — статус подписки и «Отменить подписку».

export const BILLING_PATH = '/api/v1/billing';
export const AUTORENEW_PATH = '/api/v1/billing/autorenew';

/** Статус подписки для «Настроек» [9305, 9327]: свежий при каждом показе экрана. */
export const billingQueryKey = ['billing', 'status'] as const;

export function billingQuery(api: ApiClient) {
  return queryOptions({
    queryKey: billingQueryKey,
    queryFn: ({ signal }) => api.request<BillingStatusDto>(BILLING_PATH, { signal }),
  });
}

/** «Отменить подписку» — отказ от автосписаний (376-ФЗ); ответ — статус заново. */
export function cancelAutorenew(api: ApiClient): Promise<BillingStatusDto> {
  return api.request<BillingStatusDto>(AUTORENEW_PATH, {
    method: 'POST',
    body: { enabled: false },
  });
}

/** Явное повторное согласие: включение не создаёт оплату (PLAN §19 п. 65). */
export function enableAutorenew(
  api: ApiClient,
  subscriptionId: string,
  terms: AutorenewTerms,
): Promise<BillingStatusDto> {
  return api.request<BillingStatusDto>(AUTORENEW_PATH, {
    method: 'POST',
    body: {
      enabled: true,
      subscription_id: subscriptionId,
      accept_autopay: true,
      expected_terms: terms,
    },
  });
}

export const CHECKOUT_DATA_PATH = '/api/v1/billing/checkout-data';
export const CHECKOUT_PATH = '/api/v1/billing/checkout';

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
