import { queryOptions } from '@tanstack/react-query';
import type {
  ProductPage,
  SupplierContactsResponse,
  SupplierDto,
  SupplierPage,
  TopSuppliersResponse,
} from '@tema/contracts';
import { keysetPages } from './catalog.ts';
import type { ApiClient } from './client.ts';

// Поставщики (PLAN §6.2): закрыты доступом — без него сервер отвечает 402 с данными шторки
// оплаты (правила paywall 1, 5). Ответы не кэшируются (`no-store`) и в persist Query не попадают.

/**
 * Список поставщиков [9314]: страницы по 30, порядок — `sort_order`, затем имя (§19 п. 36).
 * Фильтр [9315] — корневые категории, логика ИЛИ (§19 п. 34); пусто — все. Аватары — пресет
 * `supplier-thumb`.
 */
export function suppliersQuery(api: ApiClient, categoryIds: readonly string[]) {
  const categories = categoryIds.join(',');
  return keysetPages<SupplierPage>(
    ['suppliers', 'list', categories],
    '/api/v1/suppliers',
    { categories },
    api,
  );
}

/**
 * «ТОП поставщики недели» на главной [9453]: первые три с флагом «ТОП» из админки (решение
 * заказчика 30.09.2026), порядок — как у списка. Аватары — пресет `supplier-thumb`.
 */
export function topSuppliersQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ['suppliers', 'top'],
    queryFn: ({ signal }) => api.request<TopSuppliersResponse>('/api/v1/suppliers/top', { signal }),
  });
}

/** Шапка страницы поставщика [9317]: имя, описание, портрет (`supplier-hero`, §5.4). */
export function supplierQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: ['suppliers', id],
    queryFn: ({ signal }) =>
      api.request<SupplierDto>(`/api/v1/suppliers/${encodeURIComponent(id)}`, { signal }),
  });
}

/** Ассортимент [9317]: новые сначала, сортировки в UI нет (§6.2). Фото — пресет `card`. */
export function supplierProductsQuery(api: ApiClient, id: string) {
  return keysetPages<ProductPage>(
    ['suppliers', id, 'products'],
    `/api/v1/suppliers/${encodeURIComponent(id)}/products`,
    {},
    api,
  );
}

/**
 * Контакты поставщика для шторки [9303]: POST — чтобы ответ не кэшировался и не предзагружался
 * (§6.2), сервер пишет `contact_reveals`. Запрашиваем при открытии шторки и не храним.
 */
export function supplierContactsQuery(api: ApiClient, supplierId: string) {
  return queryOptions({
    queryKey: ['suppliers', supplierId, 'contacts'],
    queryFn: ({ signal }) =>
      api.request<SupplierContactsResponse>(
        `/api/v1/suppliers/${encodeURIComponent(supplierId)}/contacts`,
        { method: 'POST', signal },
      ),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}
