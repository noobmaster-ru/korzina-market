import { z } from 'zod';
import { productPageSchema } from './catalog.ts';
import { currencySchema, idParamsSchema, optionalQuery } from './common.ts';
import { errorResponseSchema, sessionErrorResponses } from './errors.ts';
import { pageQuerySchema, productSortSchema } from './pagination.ts';
import { paymentRequiredResponseSchema } from './paywall.ts';
import { defineRoute } from './route.ts';
import { supplierPageSchema } from './suppliers.ts';

// Избранное [9295, 9321, 9322] хранится на сервере (§6.2: CloudStorage ненадёжен по ToS 6.3).
// Товары — без доступа можно; поставщики — только с доступом (§6.2, §19 п. 17).

/**
 * Счётчики избранного. Бейдж на сердце нав-бара = `total` = товары + поставщики [9321/9322].
 * Без доступа поставщики не отдаются ни в каком виде (правило paywall 1): `suppliers = 0`.
 */
export const favoriteCountsSchema = z.object({
  products: z.int().nonnegative(),
  suppliers: z.int().nonnegative(),
  total: z.int().nonnegative(),
});
export type FavoriteCounts = z.infer<typeof favoriteCountsSchema>;

export const FAVORITES_QUERY_MAX_LENGTH = 100;

const favoritesSearchSchema = optionalQuery(
  z.string().trim().min(1).max(FAVORITES_QUERY_MAX_LENGTH),
);

/**
 * «Найти в избранном» и сортировка [9321]. `new` — последние добавленные в избранное сначала
 * (решение заказчика 28.09.2026, §19 п. 47); `price_asc` и `price_desc` — как в каталоге.
 */
export const favoriteProductsQuerySchema = pageQuerySchema.extend({
  q: favoritesSearchSchema,
  sort: productSortSchema.default('new'),
});

/** Поиск по имени без сортировки [9322]; порядок — последние добавленные сначала. */
export const favoriteSuppliersQuerySchema = pageQuerySchema.extend({
  q: favoritesSearchSchema,
});

const favoriteErrors = { ...sessionErrorResponses, 404: errorResponseSchema } as const;
const paidFavoriteErrors = { ...favoriteErrors, 402: paymentRequiredResponseSchema } as const;

export const favoriteProductsRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/favorites/products',
  auth: 'session',
  requiresAccess: false,
  schema: {
    querystring: favoriteProductsQuerySchema,
    response: { 200: productPageSchema, ...sessionErrorResponses },
  },
});

/** Добавить товар (идемпотентно). 404 — товара нет или он не опубликован. */
export const addFavoriteProductRoute = defineRoute({
  method: 'PUT',
  path: '/api/v1/favorites/products/:id',
  auth: 'session',
  requiresAccess: false,
  schema: { params: idParamsSchema, response: { 200: favoriteCountsSchema, ...favoriteErrors } },
});

/** Убрать товар (идемпотентно: отсутствующий — тоже 200). */
export const removeFavoriteProductRoute = defineRoute({
  method: 'DELETE',
  path: '/api/v1/favorites/products/:id',
  auth: 'session',
  requiresAccess: false,
  schema: { params: idParamsSchema, response: { 200: favoriteCountsSchema, ...favoriteErrors } },
});

export const favoriteSuppliersRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/favorites/suppliers',
  auth: 'session',
  requiresAccess: true,
  schema: {
    querystring: favoriteSuppliersQuerySchema,
    response: {
      200: supplierPageSchema,
      ...sessionErrorResponses,
      402: paymentRequiredResponseSchema,
    },
  },
});

/** Кнопка «Избранное» на странице поставщика [9317]. */
export const addFavoriteSupplierRoute = defineRoute({
  method: 'PUT',
  path: '/api/v1/favorites/suppliers/:id',
  auth: 'session',
  requiresAccess: true,
  schema: {
    params: idParamsSchema,
    response: { 200: favoriteCountsSchema, ...paidFavoriteErrors },
  },
});

export const removeFavoriteSupplierRoute = defineRoute({
  method: 'DELETE',
  path: '/api/v1/favorites/suppliers/:id',
  auth: 'session',
  requiresAccess: true,
  schema: {
    params: idParamsSchema,
    response: { 200: favoriteCountsSchema, ...paidFavoriteErrors },
  },
});

// ─── Настройки пользователя ────────────────────────────────────────────────

/** Валюта товаров RUB/KZT [скрин 9296] → `users.currency`. */
export const meSettingsBodySchema = z.object({ currency: currencySchema });
export const meSettingsResponseSchema = z.object({ currency: currencySchema });
export type MeSettingsResponse = z.infer<typeof meSettingsResponseSchema>;

export const meSettingsRoute = defineRoute({
  method: 'PATCH',
  path: '/api/v1/me/settings',
  auth: 'session',
  requiresAccess: false,
  schema: {
    body: meSettingsBodySchema,
    response: { 200: meSettingsResponseSchema, ...sessionErrorResponses },
  },
});
