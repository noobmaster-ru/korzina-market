import { queryOptions } from '@tanstack/react-query';
import type { FaqResponse } from '@tema/contracts';
import type { ApiClient } from './client.ts';

// «Профиль» и FAQ приложения (PLAN §6.2): валюта — `PATCH /v1/me/settings`
// (profile/currency.ts), FAQ — `GET /v1/faq`, общий для всех пользователей.

export const ME_SETTINGS_PATH = '/api/v1/me/settings';

/**
 * FAQ приложения [9306–9313]: вопросы и ответы (абзацы и списки) из админки. Тексты с бренд-
 * плейсхолдерами `{BRAND}` — как и остальные строки до бренд-ассетов заказчика (§19 п. 25).
 */
export function faqQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ['faq'],
    queryFn: ({ signal }) => api.request<FaqResponse>('/api/v1/faq', { signal }),
  });
}
