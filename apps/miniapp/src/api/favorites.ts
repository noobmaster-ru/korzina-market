import type { ProductPage, ProductSort, SupplierPage } from '@tema/contracts';
import { keysetPages } from './catalog.ts';
import type { ApiClient } from './client.ts';

// Списки экрана «Избранное» (PLAN §6.2) [9295, 9321, 9322]: товары — и без доступа, поставщики —
// только с доступом (без него сервер отвечает 402, правило paywall 1). Ответы пользовательские
// (`no-store`), в persist Query не попадают.

export type FavoriteKind = 'products' | 'suppliers';

/** Префикс ключей списков вида: избранное изменилось — список перечитать. */
export function favoritesListKey(kind: FavoriteKind) {
  return ['favorites', kind, 'list'] as const;
}

/**
 * Избранные товары [9321]: «Найти в избранном» и сортировка [9320], страницы по 30. «Новинки» —
 * последние добавленные в избранное сначала (решение заказчика 28.09.2026, §19 п. 47).
 */
export function favoriteProductsQuery(api: ApiClient, q: string | undefined, sort: ProductSort) {
  return keysetPages<ProductPage>(
    [...favoritesListKey('products'), q ?? '', sort],
    '/api/v1/favorites/products',
    { q, sort },
    api,
  );
}

/**
 * Избранные поставщики [9322]: поиск по имени, сортировки нет — последние добавленные сначала.
 * Аватары — пресет `supplier-thumb`.
 */
export function favoriteSuppliersQuery(api: ApiClient, q: string | undefined) {
  return keysetPages<SupplierPage>(
    [...favoritesListKey('suppliers'), q ?? ''],
    '/api/v1/favorites/suppliers',
    { q },
    api,
  );
}
