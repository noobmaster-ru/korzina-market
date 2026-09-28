import { queryOptions } from '@tanstack/react-query';
import type { SupplierContactsResponse } from '@tema/contracts';
import type { ApiClient } from './client.ts';

// Поставщики (PLAN §6.2): закрыты доступом — без него сервер отвечает 402 с данными шторки
// оплаты (правила paywall 1, 5). Ответы не кэшируются (`no-store`) и в persist Query не попадают.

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
