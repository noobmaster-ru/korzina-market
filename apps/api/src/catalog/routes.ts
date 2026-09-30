import {
  catalogSchema,
  categoryResponseSchema,
  faqResponseSchema,
  PAGE_SIZE_MAX,
  type ProductSort,
  productDetailSchema,
  productPageSchema,
  type RouteContract,
  type RouteSchema,
  routes,
  supplierPageSchema,
  supplierSchema,
  topSuppliersResponseSchema,
} from '@tema/contracts';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { loadAccess, type UserAccess } from '../access.ts';
import type { RouteModule } from '../app.ts';
import { type RouteHook, requireUser } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { type CacheSlot, sharedCatalogCache, slotEtag } from './cache.ts';
import { categoryProductFilter, loadCategory, loadFaq } from './categories.ts';
import {
  decodeFavoriteCursor,
  decodeProductCursor,
  decodeSearchCursor,
  decodeSupplierCursor,
} from './cursor.ts';
import {
  addFavoriteProduct,
  addFavoriteSupplier,
  listFavoriteProducts,
  listFavoriteSuppliers,
  removeFavoriteProduct,
  removeFavoriteSupplier,
} from './favorites.ts';
import { loadFavoriteCounts } from './favorites-summary.ts';
import { notModified, publicResponse, USER_CACHE_CONTROL } from './http-cache.ts';
import { listProductCards, loadProductDetail } from './products.ts';
import { createRateLimitHook } from './rate-limit.ts';
import { searchProducts, searchTerms } from './search.ts';
import { requestSettings } from './settings.ts';
import { cachedCatalogSnapshot, SNAPSHOT_SLOT } from './snapshot.ts';
import {
  listSupplierProducts,
  listSuppliers,
  listTopSuppliers,
  loadSupplier,
  revealSupplierContacts,
} from './suppliers.ts';

/**
 * Публичные маршруты Mini App этапа 1.4 (PLAN §6.2): плитки, категории и их товары, «Акции»,
 * «Горячие предложения» (карусель и список, этап 6.5), товар, поиск, FAQ, поставщики (список,
 * ТОП недели, страница, ассортимент, контакты), избранное, `PATCH /v1/me/settings`. Контракты —
 * `routes` из @tema/contracts.
 *
 * - Доступ: `ctx.route` ставит Bearer-сессию, а для `requiresAccess` — хук доступа (402 с
 *   данными шторки оплаты и `Cache-Control: private, no-store`, src/access.ts).
 * - Rate limit по users.id (§6.4) — между сессией и доступом (./rate-limit.ts).
 * - Общие ответы каталога — из кэша Valkey по версии каталога (./cache.ts) с ETag и 304
 *   (./http-cache.ts). В кэш идут только канонические запросы (`firstPage`, id из каталога):
 *   курсор, `limit` и строку поиска присылает клиент, и ключ из них позволил бы любому
 *   пользователю забить Valkey (ревью безопасности этапа 1). Дальние страницы и поиск — из БД.
 *   Пользовательские ответы — `private, no-store`, мимо кэша.
 */
export const catalogRoutes: RouteModule = (app, ctx) => {
  const cache = sharedCatalogCache(ctx, app.log);
  const limitDeps = { db: ctx.db, valkey: ctx.valkey, now: ctx.now };
  const apiLimit = createRateLimitHook(limitDeps, ['api']);
  const searchLimit = createRateLimitHook(limitDeps, ['api', 'search']);

  /** Опции маршрута по контракту + лимит сразу после сессии (до проверки доступа). */
  function route<S extends RouteSchema>(contract: RouteContract<S>, limit: RouteHook = apiLimit) {
    const base = ctx.route(contract);
    const [session, ...rest] = base.onRequest;
    if (contract.auth !== 'session' || session === undefined) {
      throw new Error(`${contract.method} ${contract.path}: маршрут каталога требует сессию`);
    }
    return { ...base, onRequest: [session, limit, ...rest] };
  }

  /**
   * Первая страница с размером по умолчанию — единственная, что попадает в общий кэш. Mini App
   * (этап 3) запрашивает первые страницы без `limit`, иначе они идут мимо кэша в БД.
   */
  const firstPage = (cursor: string | undefined, limit: number) =>
    cursor === undefined && limit === PAGE_SIZE_MAX;

  const catalogVersion = async (request: FastifyRequest) =>
    (await requestSettings(ctx.db, request)).catalogVersion;

  /** Доступ пользователя там, где маршрут открыт всем, но ответ от доступа зависит. */
  async function userAccess(request: FastifyRequest): Promise<UserAccess> {
    const access = await loadAccess(ctx.db, requireUser(request).id, ctx.now());
    if (access === null) throw new ApiError('unauthorized', 'Пользователь не найден');
    return access;
  }

  /** `null` из кэша → 404; ETag у ответа об ошибке не оставляем. */
  function found<T>(value: T | null, reply: { removeHeader(name: string): unknown }, what: string) {
    if (value !== null) return value;
    reply.removeHeader('etag');
    throw new ApiError('not_found', `${what} не найден(а)`);
  }

  const slots = {
    category: cache.slot('category', categoryResponseSchema),
    categoryProducts: cache.slot('category-products', productPageSchema),
    promo: cache.slot('promo-products', productPageSchema),
    hot: cache.slot('hot-products', productPageSchema),
    hotList: cache.slot('hot-list', productPageSchema),
    product: cache.slot('product', productDetailSchema),
    // Поиск в Valkey не кэшируется (строка запроса произвольная), слот — только для ETag.
    search: cache.slot('search', productPageSchema),
    faq: cache.slot('faq', faqResponseSchema),
    suppliers: cache.slot('suppliers', supplierPageSchema),
    topSuppliers: cache.slot('top-suppliers', topSuppliersResponseSchema),
    supplier: cache.slot('supplier', supplierSchema),
    supplierProducts: cache.slot('supplier-products', productPageSchema),
  } satisfies Record<string, CacheSlot<unknown>>;

  // ─── Каталог: виден всем, в том числе без доступа [решение 5] ──────────────

  app.route({
    ...route(routes.tiles),
    handler: async (request, reply) => {
      const version = await catalogVersion(request);
      const etag = slotEtag(cache.slot(SNAPSHOT_SLOT, catalogSchema), version, 'tiles');
      if (publicResponse(request, reply, etag)) return notModified(reply);
      const snapshot = await cachedCatalogSnapshot(cache, ctx.db, ctx.imgproxy, version);
      return { version: snapshot.version, tiles: snapshot.tiles };
    },
  });

  app.route({
    ...route(routes.category),
    handler: async (request, reply) => {
      const { id } = request.params;
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.category, version))) {
        return notModified(reply);
      }
      const category = await cache.get(slots.category, {
        version,
        params: [id],
        load: () => loadCategory(ctx.db, ctx.imgproxy, id),
      });
      return found(category, reply, 'Категория');
    },
  });

  app.route({
    ...route(routes.categoryProducts),
    handler: async (request, reply) => {
      const { id } = request.params;
      const { sort, cursor, limit } = request.query;
      const after = decodeProductCursor(cursor, sort);
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.categoryProducts, version))) {
        return notModified(reply);
      }
      const page = await cache.get(slots.categoryProducts, {
        version,
        params: [id, sort],
        cacheable: firstPage(cursor, limit),
        load: async () => {
          const filter = await categoryProductFilter(ctx.db, id);
          if (filter === null) return null;
          return listProductCards(ctx.db, ctx.imgproxy, {
            filter,
            sort,
            after,
            limit,
            preset: 'card',
          });
        },
      });
      return found(page, reply, 'Категория');
    },
  });

  app.route({
    ...route(routes.promoProducts),
    handler: async (request, reply) => {
      const { sort, cursor, limit } = request.query;
      const after = decodeProductCursor(cursor, sort);
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.promo, version))) {
        return notModified(reply);
      }
      const page = await cache.get(slots.promo, {
        version,
        params: [sort],
        cacheable: firstPage(cursor, limit),
        // «Акции» — товары со старой ценой (§19 п. 31).
        load: () =>
          listProductCards(ctx.db, ctx.imgproxy, {
            filter: sql<boolean>`p.old_price_rub IS NOT NULL`,
            sort,
            after,
            limit,
            preset: 'card',
          }),
      });
      return found(page, reply, 'Список');
    },
  });

  app.route({
    ...route(routes.hotProducts),
    handler: async (request, reply) => {
      const { cursor, limit } = request.query;
      const sort: ProductSort = 'new';
      const after = decodeProductCursor(cursor, sort);
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.hot, version))) {
        return notModified(reply);
      }
      const page = await cache.get(slots.hot, {
        version,
        params: [],
        cacheable: firstPage(cursor, limit),
        // Ручной флаг Hot (§19 п. 19), новые сначала; фото — пресет карусели `hot` [9326].
        load: () =>
          listProductCards(ctx.db, ctx.imgproxy, {
            filter: sql<boolean>`p.is_hot`,
            sort,
            after,
            limit,
            preset: 'hot',
          }),
      });
      return found(page, reply, 'Список');
    },
  });

  app.route({
    ...route(routes.hotList),
    handler: async (request, reply) => {
      const { sort, cursor, limit } = request.query;
      const after = decodeProductCursor(cursor, sort);
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.hotList, version))) {
        return notModified(reply);
      }
      const page = await cache.get(slots.hotList, {
        version,
        params: [sort],
        cacheable: firstPage(cursor, limit),
        // Список «Горячие предложения» [9455]: те же товары Hot, что в карусели, с сортировками
        // «Акций»; фото — пресет списков `card`. Hot ставят вручную, товаров немного: для цены
        // своего индекса нет, сортирует выборка по `products_hot_idx`.
        load: () =>
          listProductCards(ctx.db, ctx.imgproxy, {
            filter: sql<boolean>`p.is_hot`,
            sort,
            after,
            limit,
            preset: 'card',
          }),
      });
      return found(page, reply, 'Список');
    },
  });

  app.route({
    ...route(routes.product),
    handler: async (request, reply) => {
      const { id } = request.params;
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.product, version))) {
        return notModified(reply);
      }
      const product = await cache.get(slots.product, {
        version,
        params: [id],
        load: () => loadProductDetail(ctx.db, ctx.imgproxy, id),
      });
      return found(product, reply, 'Товар');
    },
  });

  app.route({
    ...route(routes.search, searchLimit),
    handler: async (request, reply) => {
      const { q, cursor, limit } = request.query;
      const after = decodeSearchCursor(cursor);
      // Имя поставщика участвует в поиске только с доступом (§6.3): ответ и ключ кэша — свои.
      const { hasAccess } = await userAccess(request);
      const variant = hasAccess ? 'access' : 'public';
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.search, version, variant))) {
        return notModified(reply);
      }
      const text = searchTerms(q).join(' ');
      return searchProducts(ctx.db, ctx.imgproxy, { q: text, hasAccess, after, limit });
    },
  });

  app.route({
    ...route(routes.faq),
    handler: async (request, reply) => {
      const version = await catalogVersion(request);
      if (publicResponse(request, reply, slotEtag(slots.faq, version))) {
        return notModified(reply);
      }
      const faq = await cache.get(slots.faq, {
        version,
        params: [],
        load: () => loadFaq(ctx.db),
      });
      return found(faq, reply, 'FAQ');
    },
  });

  // ─── Настройки пользователя ────────────────────────────────────────────────

  app.route({
    ...route(routes.meSettings),
    handler: async (request, reply) => {
      const user = requireUser(request);
      const row = await ctx.db
        .updateTable('users')
        .set({ currency: request.body.currency })
        .where('id', '=', user.id)
        .returning('currency')
        .executeTakeFirst();
      if (row === undefined) throw new ApiError('unauthorized', 'Пользователь не найден');
      reply.header('cache-control', USER_CACHE_CONTROL);
      return { currency: row.currency };
    },
  });

  // ─── Избранные товары: без доступа тоже ────────────────────────────────────

  app.route({
    ...route(routes.favoriteProducts),
    handler: async (request, reply) => {
      const user = requireUser(request);
      const { q, sort, cursor, limit } = request.query;
      const base = { userId: user.id, q, limit };
      // «Новинки» — по времени добавления в избранное (§19 п. 47): свой курсор.
      const query =
        sort === 'new'
          ? { ...base, sort, after: decodeFavoriteCursor('products', cursor) }
          : { ...base, sort, after: decodeProductCursor(cursor, sort) };
      reply.header('cache-control', USER_CACHE_CONTROL);
      return listFavoriteProducts(ctx.db, ctx.imgproxy, query);
    },
  });

  app.route({
    ...route(routes.addFavoriteProduct),
    handler: async (request, reply) => {
      const user = requireUser(request);
      if (!(await addFavoriteProduct(ctx.db, user.id, request.params.id))) {
        throw new ApiError('not_found', 'Товар не найден');
      }
      const { hasAccess } = await userAccess(request);
      reply.header('cache-control', USER_CACHE_CONTROL);
      return loadFavoriteCounts(ctx.db, user.id, hasAccess);
    },
  });

  app.route({
    ...route(routes.removeFavoriteProduct),
    handler: async (request, reply) => {
      const user = requireUser(request);
      await removeFavoriteProduct(ctx.db, user.id, request.params.id);
      const { hasAccess } = await userAccess(request);
      reply.header('cache-control', USER_CACHE_CONTROL);
      return loadFavoriteCounts(ctx.db, user.id, hasAccess);
    },
  });

  // ─── Только с доступом: 402 отвечает хук доступа, до обработчика ────────────
  // Cache-Control: private, no-store ставит тот же хук (§6.2, правило paywall 3), поэтому
  // ETag здесь не нужен: клиент такие ответы не хранит. Кэш Valkey — серверный и общий для
  // всех пользователей с доступом.

  app.route({
    ...route(routes.suppliers),
    handler: async (request) => {
      const { categories, cursor, limit } = request.query;
      const afterId = decodeSupplierCursor(cursor);
      const categoryIds = [...new Set(categories)].sort();
      const page = await cache.get(slots.suppliers, {
        version: await catalogVersion(request),
        params: [categoryIds],
        // Без фильтра или с одной категорией: сочетаний чипов [9315] слишком много для кэша.
        cacheable: firstPage(cursor, limit) && categoryIds.length <= 1,
        // Пустая страница — и у несуществующей категории: такую запись не заводим.
        shouldStore: (value) => value.items.length > 0,
        load: () => listSuppliers(ctx.db, ctx.imgproxy, { categoryIds, afterId, limit }),
      });
      if (page === null) throw new Error('список поставщиков не может быть пустым значением');
      return page;
    },
  });

  // Статический путь: find-my-way выбирает его раньше `/suppliers/:id` при любом порядке
  // регистрации, а `:id` с «top» и не прошёл бы схему (uuid).
  app.route({
    ...route(routes.topSuppliers),
    handler: async (request) => {
      const top = await cache.get(slots.topSuppliers, {
        version: await catalogVersion(request),
        // Ввода клиента нет: одна запись на версию каталога, пустой блок — тоже.
        params: [],
        load: () => listTopSuppliers(ctx.db, ctx.imgproxy),
      });
      if (top === null) throw new Error('ТОП поставщиков не может быть пустым значением');
      return top;
    },
  });

  app.route({
    ...route(routes.supplier),
    handler: async (request, reply) => {
      const { id } = request.params;
      const supplier = await cache.get(slots.supplier, {
        version: await catalogVersion(request),
        params: [id],
        load: () => loadSupplier(ctx.db, ctx.imgproxy, id),
      });
      return found(supplier, reply, 'Поставщик');
    },
  });

  app.route({
    ...route(routes.supplierProducts),
    handler: async (request, reply) => {
      const { id } = request.params;
      const { cursor, limit } = request.query;
      const after = decodeProductCursor(cursor, 'new');
      const page = await cache.get(slots.supplierProducts, {
        version: await catalogVersion(request),
        params: [id],
        cacheable: firstPage(cursor, limit),
        load: () => listSupplierProducts(ctx.db, ctx.imgproxy, { supplierId: id, after, limit }),
      });
      return found(page, reply, 'Поставщик');
    },
  });

  app.route({
    ...route(routes.supplierContacts),
    handler: async (request, reply) => {
      const user = requireUser(request);
      const contacts = await revealSupplierContacts(ctx.db, user.id, request.params.id);
      return { contacts: found(contacts, reply, 'Поставщик') };
    },
  });

  app.route({
    ...route(routes.favoriteSuppliers),
    handler: async (request) => {
      const user = requireUser(request);
      const { q, cursor, limit } = request.query;
      const after = decodeFavoriteCursor('suppliers', cursor);
      return listFavoriteSuppliers(ctx.db, ctx.imgproxy, { userId: user.id, q, after, limit });
    },
  });

  app.route({
    ...route(routes.addFavoriteSupplier),
    handler: async (request) => {
      const user = requireUser(request);
      if (!(await addFavoriteSupplier(ctx.db, user.id, request.params.id))) {
        throw new ApiError('not_found', 'Поставщик не найден');
      }
      return loadFavoriteCounts(ctx.db, user.id, true);
    },
  });

  app.route({
    ...route(routes.removeFavoriteSupplier),
    handler: async (request) => {
      const user = requireUser(request);
      await removeFavoriteSupplier(ctx.db, user.id, request.params.id);
      return loadFavoriteCounts(ctx.db, user.id, true);
    },
  });
};
