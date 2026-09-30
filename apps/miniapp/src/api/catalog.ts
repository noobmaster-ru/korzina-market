import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { rootRouteId, useRouteContext } from '@tanstack/react-router';
import type { CategoryResponse, ProductDetailDto, ProductPage, ProductSort } from '@tema/contracts';
import type { ApiClient } from './client.ts';

// Запросы каталога Mini App (PLAN §6.2). Контракты — только типами: рантайм @tema/contracts
// тянет zod в стартовый бандл (§5.3). Ответы каталога общие для всех пользователей, сердца
// ставятся по набору id из bootstrap (§6.1 п. 2).

/** Минимальная длина запроса поиска (`SEARCH_QUERY_MIN_LENGTH` в @tema/contracts, §19 п. 38). */
export const SEARCH_MIN_LENGTH = 2;

/**
 * Максимальная длина запроса поиска и «Найти в избранном» (`SEARCH_QUERY_MAX_LENGTH`,
 * `FAVORITES_QUERY_MAX_LENGTH` в @tema/contracts): длиннее API ответит 400.
 */
export const SEARCH_MAX_LENGTH = 100;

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
 * Карусель «ТОП товары недели» на главной [9451]: первая страница `is_hot`, фото — пресет `hot`.
 * Весь список — по шеврону, «Горячие предложения» [9455] (`hotListQuery`).
 */
export function hotProductsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ['catalog', 'hot'],
    queryFn: ({ signal }) => api.request<ProductPage>('/api/v1/hot/products', { signal }),
  });
}

/** Страницы списка по 30 (keyset, §6.2): курсор следующей — в ответе, `null` — последняя. */
export function keysetPages<TPage extends { next_cursor: string | null }>(
  queryKey: readonly unknown[],
  path: string,
  params: Record<string, string | undefined>,
  api: ApiClient,
) {
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      api.request<TPage>(apiPath(path, { ...params, cursor: pageParam }), { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

/** Страницы товаров по 30. */
function productPages(
  queryKey: readonly unknown[],
  path: string,
  params: Record<string, string>,
  api: ApiClient,
) {
  return keysetPages<ProductPage>(queryKey, path, params, api);
}

/** Поиск на месте [9319]: товары по релевантности, страницы по 30 (keyset, §6.2). */
export function searchQuery(api: ApiClient, q: string) {
  return productPages(['catalog', 'search', q], '/api/v1/search', { q }, api);
}

/**
 * Экран категории [9298/9299]: подкатегории с миниатюрами (пресет `thumb`). «Все товары» —
 * клиентская строка (@tema/contracts `categoryResponseSchema`).
 */
export function categoryQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: ['catalog', 'category', id],
    queryFn: ({ signal }) =>
      api.request<CategoryResponse>(`/api/v1/categories/${encodeURIComponent(id)}`, { signal }),
  });
}

/**
 * Товары подкатегории или «Все товары» корневой категории [9300] (сервер отдаёт товары всех её
 * подкатегорий), сортировка [9320].
 */
export function categoryProductsQuery(api: ApiClient, id: string, sort: ProductSort) {
  return productPages(
    ['catalog', 'category-products', id, sort],
    `/api/v1/categories/${encodeURIComponent(id)}/products`,
    { sort },
    api,
  );
}

/** «Акции» [9318]: товары со старой ценой (§19 п. 31), сортировка [9320]. */
export function promoProductsQuery(api: ApiClient, sort: ProductSort) {
  return productPages(['catalog', 'promo', sort], '/api/v1/promo/products', { sort }, api);
}

/** «Горячие предложения» [9455]: все товары с флагом Hot (§19 п. 43), сортировка [9320]. */
export function hotListQuery(api: ApiClient, sort: ProductSort) {
  return productPages(['catalog', 'hot-list', sort], '/api/v1/hot/list', { sort }, api);
}

/**
 * Страница товара [9301, 9302]: фото галереи (пресет `gallery`), цены, описание, поставщик
 * `{id, name}`. Грузится заранее по нажатию на карточку (§5.3, `usePrefetchProduct`).
 */
export function productQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: ['catalog', 'product', id],
    queryFn: ({ signal }) =>
      api.request<ProductDetailDto>(`/api/v1/products/${encodeURIComponent(id)}`, { signal }),
  });
}
