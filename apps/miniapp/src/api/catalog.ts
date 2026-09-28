import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { rootRouteId, useRouteContext } from '@tanstack/react-router';
import type { ProductPage } from '@tema/contracts';
import type { ApiClient } from './client.ts';

// Запросы каталога Mini App (PLAN §6.2). Контракты — только типами: рантайм @tema/contracts
// тянет zod в стартовый бандл (§5.3). Ответы каталога общие для всех пользователей, сердца
// ставятся по набору id из bootstrap (§6.1 п. 2).

/** Минимальная длина запроса поиска (`SEARCH_QUERY_MIN_LENGTH` в @tema/contracts, §19 п. 38). */
export const SEARCH_MIN_LENGTH = 2;

/** API-клиент из контекста роутера (main.tsx). */
export function useApi(): ApiClient {
  return useRouteContext({ from: rootRouteId }).api;
}

/** Путь с search-параметрами; пустые значения не пишем. */
export function apiPath(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(name, value);
  }
  const query = search.toString();
  return query === '' ? path : `${path}?${query}`;
}

/**
 * «Горячие предложения» на главной без доступа [9326]: первая страница `is_hot`, фото — пресет
 * `hot`. Весь список Hot — по шеврону [ждём скрин].
 */
export function hotProductsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ['catalog', 'hot'],
    queryFn: ({ signal }) => api.request<ProductPage>('/api/v1/hot/products', { signal }),
  });
}

/** Поиск на месте [9319]: товары по релевантности, страницы по 30 (keyset, §6.2). */
export function searchQuery(api: ApiClient, q: string) {
  return infiniteQueryOptions({
    queryKey: ['catalog', 'search', q],
    queryFn: ({ pageParam, signal }) =>
      api.request<ProductPage>(apiPath('/api/v1/search', { q, cursor: pageParam }), { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}
