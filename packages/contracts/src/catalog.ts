import { z } from 'zod';
import { idParamsSchema, kopecksSchema, uuidSchema } from './common.ts';
import { errorResponseSchema, sessionErrorResponses } from './errors.ts';
import { imageSourcesSchema, photoSchema } from './images.ts';
import { pageQuerySchema, pageSchema, productSortSchema } from './pagination.ts';
import { defineRoute } from './route.ts';

// Публичный каталог Mini App (§6.2). Каталог виден и без доступа [решение 5]: все маршруты
// здесь — `requiresAccess: false`. Ответы кэшируются общими для всех пользователей (ключ —
// версия каталога, §6.4), поэтому в них нет пользовательских полей: сердца клиент ставит
// по `favorites.product_ids` из bootstrap (§6.1 п. 2, §6.2 «DTO товара»).

// ─── Плитки и категории ────────────────────────────────────────────────────

/** Куда ведёт плитка (§9 `tiles`): категория, «Акции» [9318] или «Поставщики» [9314]. */
export const tileTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('category'), category_id: uuidSchema }),
  z.object({ type: z.literal('promo') }),
  z.object({ type: z.literal('suppliers') }),
]);

/** Плитка главной и каталога [9294/9297]: пресет `tile`; `null` — плейсхолдер (§19 п. 25). */
export const tileSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  image: imageSourcesSchema.nullable(),
  target: tileTargetSchema,
});
export type TileDto = z.infer<typeof tileSchema>;

/**
 * Узел дерева категорий в bootstrap: корневые (чипы фильтра поставщиков [9315]) и их
 * подкатегории — только активные, в порядке `sort_order`. Картинок нет: экран категории
 * берёт их из `GET /v1/categories/:id`.
 */
export const categoryNodeSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  children: z.array(z.object({ id: uuidSchema, title: z.string() })),
});
export type CategoryNodeDto = z.infer<typeof categoryNodeSchema>;

/** Плитки и дерево категорий с версией каталога (§6.1 п. 2, §6.4). */
export const catalogSchema = z.object({
  /** `app_settings.catalog_version`: растёт при любой правке каталога (триггер БД, §6.4). */
  version: z.int().positive(),
  tiles: z.array(tileSchema),
  categories: z.array(categoryNodeSchema),
});
export type CatalogDto = z.infer<typeof catalogSchema>;

export const tilesResponseSchema = catalogSchema.pick({ version: true, tiles: true });
export type TilesResponse = z.infer<typeof tilesResponseSchema>;

/** Подкатегория в списке [9299]: пресет `thumb`; `null` — плейсхолдер. */
export const subcategorySchema = z.object({
  id: uuidSchema,
  title: z.string(),
  image: imageSourcesSchema.nullable(),
});

/**
 * Экран категории [9298/9299]: «Все товары» (клиент, ведёт на `/categories/:id/products`
 * корневой) + подкатегории. Для подкатегории `children` пуст.
 */
export const categoryResponseSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  parent_id: uuidSchema.nullable(),
  children: z.array(subcategorySchema),
});
export type CategoryResponse = z.infer<typeof categoryResponseSchema>;

// ─── Товары ────────────────────────────────────────────────────────────────

const priceFields = {
  /** Копейки (см. `kopecksSchema`). */
  price: kopecksSchema,
  /** Старая цена, копейки [9318]; показывается везде, где есть (§19 п. 32). */
  old_price: kopecksSchema.nullable(),
  /** `round((1 − price/old_price)·100)` (§6.2); `null` без старой цены. Цвет — §19 п. 30. */
  discount_percent: z.int().min(0).max(100).nullable(),
  /** Ручной флаг «Hot» (§19 п. 19). */
  is_hot: z.boolean(),
};

/**
 * Карточка товара в сетке [9300, 9318, 9326]. Без `is_favorite` (§6.2). Фото — все готовые
 * по порядку: `card` в списках, `hot` в карусели «Горячие предложения».
 */
export const productCardSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  ...priceFields,
  images: z.array(photoSchema),
});
export type ProductCardDto = z.infer<typeof productCardSchema>;

export const productPageSchema = pageSchema(productCardSchema);
export type ProductPage = z.infer<typeof productPageSchema>;

/**
 * Страница товара [9301–9302]: галерея (`gallery`), цены, описание, поставщик. Имя поставщика
 * видно и без доступа (§19 п. 17); `supplier.id` нужен для контактов и страницы поставщика.
 */
export const productDetailSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  ...priceFields,
  images: z.array(photoSchema),
  supplier: z.object({ id: uuidSchema, name: z.string() }),
});
export type ProductDetailDto = z.infer<typeof productDetailSchema>;

/** `?sort=&cursor=&limit=` для списков с сортировкой [9320]. */
export const productListQuerySchema = pageQuerySchema.extend({
  sort: productSortSchema.default('new'),
});

/** Минимальная длина запроса поиска — 2 символа (§19 п. 38). */
export const SEARCH_QUERY_MIN_LENGTH = 2;
export const SEARCH_QUERY_MAX_LENGTH = 100;

/**
 * `?q=&cursor=&limit=`. Только товары (§19 п. 38); сортировка — по релевантности, в UI её нет.
 * Имя поставщика участвует в поиске только при доступе (§6.3).
 */
export const searchQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(SEARCH_QUERY_MIN_LENGTH).max(SEARCH_QUERY_MAX_LENGTH),
});

// ─── FAQ приложения [9306–9313] ────────────────────────────────────────────

/** Абзац или маркированный список; та же форма — `FaqAnswerBlock` в @tema/db. */
export const faqAnswerBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('paragraph'), text: z.string().min(1) }),
  z.object({ type: z.literal('bullets'), items: z.array(z.string().min(1)).min(1) }),
]);
export type FaqAnswerBlockDto = z.infer<typeof faqAnswerBlockSchema>;

export const faqItemSchema = z.object({
  id: uuidSchema,
  question: z.string(),
  answer_blocks: z.array(faqAnswerBlockSchema),
});

export const faqResponseSchema = z.object({ items: z.array(faqItemSchema) });
export type FaqResponse = z.infer<typeof faqResponseSchema>;

// ─── Маршруты ──────────────────────────────────────────────────────────────

const withNotFound = { ...sessionErrorResponses, 404: errorResponseSchema } as const;

export const tilesRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/tiles',
  auth: 'session',
  requiresAccess: false,
  schema: { response: { 200: tilesResponseSchema, ...sessionErrorResponses } },
});

export const categoryRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/categories/:id',
  auth: 'session',
  requiresAccess: false,
  schema: { params: idParamsSchema, response: { 200: categoryResponseSchema, ...withNotFound } },
});

/** Подкатегория или «Все товары» корневой (товары всех её подкатегорий). */
export const categoryProductsRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/categories/:id/products',
  auth: 'session',
  requiresAccess: false,
  schema: {
    params: idParamsSchema,
    querystring: productListQuerySchema,
    response: { 200: productPageSchema, ...withNotFound },
  },
});

/** «Акции» [9318]: опубликованные товары со старой ценой (§19 п. 31). */
export const promoProductsRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/promo/products',
  auth: 'session',
  requiresAccess: false,
  schema: {
    querystring: productListQuerySchema,
    response: { 200: productPageSchema, ...sessionErrorResponses },
  },
});

/**
 * Карусель Hot на главной [9326, 9451]: `is_hot`, новые сначала. Фото — пресет `hot`. Шеврон
 * ведёт на список «Горячие предложения» [9455] (§19 п. 43) — `hotListRoute`.
 */
export const hotProductsRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/hot/products',
  auth: 'session',
  requiresAccess: false,
  schema: {
    querystring: pageQuerySchema,
    response: { 200: productPageSchema, ...sessionErrorResponses },
  },
});

/**
 * Список «Горячие предложения» [9455] по шеврону карусели «ТОП товары недели» [9451] (этап 6.5,
 * решение заказчика 30.09.2026): те же товары `is_hot`, что в карусели, с сортировками, как у
 * «Акций» [9320]. Фото — пресет `card`, как в списках.
 */
export const hotListRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/hot/list',
  auth: 'session',
  requiresAccess: false,
  schema: {
    querystring: productListQuerySchema,
    response: { 200: productPageSchema, ...sessionErrorResponses },
  },
});

export const productRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/products/:id',
  auth: 'session',
  requiresAccess: false,
  schema: { params: idParamsSchema, response: { 200: productDetailSchema, ...withNotFound } },
});

export const searchRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/search',
  auth: 'session',
  requiresAccess: false,
  schema: {
    querystring: searchQuerySchema,
    response: { 200: productPageSchema, ...sessionErrorResponses },
  },
});

export const faqRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/faq',
  auth: 'session',
  requiresAccess: false,
  schema: { response: { 200: faqResponseSchema, ...sessionErrorResponses } },
});
