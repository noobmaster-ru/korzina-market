import type { ProductPage, ProductSort, SupplierPage } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import { type RawBuilder, sql } from 'kysely';
import { encodeFavoriteCursor, type FavoriteKey, type ProductKey } from './cursor.ts';
import { listProductCards, microsUtc, toProductCards } from './products.ts';
import { prefixTsQuery, searchTerms } from './search.ts';
import { supplierDto } from './suppliers.ts';
import { productIsVisible, supplierIsVisible } from './visibility.ts';

// Избранное [9295, 9321, 9322] (§6.2): хранится на сервере. Товары — без доступа можно,
// поставщики — только с доступом (маршруты с `requiresAccess`, §19 п. 17). Ответы
// пользовательские: общий кэш их не хранит.

/**
 * «Найти в избранном» по товарам [9321]: подстрока названия (регистр не важен) или слова с
 * морфологией и префиксом, как в поиске (§6.3). Только название и описание — имя поставщика
 * без доступа не ищется (правило paywall 1).
 */
function productTextFilter(q: string): RawBuilder<boolean> {
  const substring = sql<boolean>`strpos(lower(p.title), lower(${q})) > 0`;
  const terms = searchTerms(q);
  if (terms.length === 0) return substring;
  return sql<boolean>`(${substring} OR p.search_tsv @@ to_tsquery('ru', ${prefixTsQuery(terms, '&')}))`;
}

/** Курсор «Новинок» — время добавления в избранное, «Дешевле» и «Дороже» — цена (./cursor.ts). */
export type FavoriteProductsQuery = {
  readonly userId: string;
  readonly q: string | undefined;
  readonly limit: number;
} & (
  | { readonly sort: 'new'; readonly after: FavoriteKey | null }
  | { readonly sort: Exclude<ProductSort, 'new'>; readonly after: ProductKey | null }
);

/**
 * Избранные товары [9321]: только видимые. «Новинки» — последние добавленные в избранное
 * сначала (решение заказчика 28.09.2026, §19 п. 47), «Дешевле» и «Дороже» — как в каталоге.
 */
export async function listFavoriteProducts(
  db: Database,
  imgproxy: ImgproxySigner,
  query: FavoriteProductsQuery,
): Promise<ProductPage> {
  const text = query.q === undefined ? undefined : productTextFilter(query.q);
  if (query.sort !== 'new') {
    const favorite = sql<boolean>`p.id IN (SELECT f.target_id FROM favorite_products f WHERE f.user_id = ${query.userId})`;
    return listProductCards(db, imgproxy, {
      filter: text === undefined ? favorite : sql<boolean>`${favorite} AND ${text}`,
      sort: query.sort,
      after: query.after,
      limit: query.limit,
      preset: 'card',
    });
  }
  // Keyset по (created_at, target_id) — как у поставщиков: последние добавленные сначала.
  let select = db
    .selectFrom('favorite_products as f')
    .innerJoin('products as p', 'p.id', 'f.target_id')
    .select([
      'p.id',
      'p.title',
      'p.price_rub',
      'p.old_price_rub',
      'p.is_hot',
      microsUtc('f.created_at').as('added_key'),
    ])
    .where('f.user_id', '=', query.userId)
    .where(productIsVisible('p'))
    .orderBy('f.created_at', 'desc')
    .orderBy('f.target_id', 'desc');
  if (text !== undefined) select = select.where(text);
  if (query.after !== null) {
    select = select.where(
      sql<boolean>`(f.created_at, f.target_id) < (${query.after.addedAt}::timestamptz, ${query.after.id}::uuid)`,
    );
  }
  const rows = await select.limit(query.limit + 1).execute();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: await toProductCards(db, imgproxy, page, 'card'),
    next_cursor:
      rows.length > query.limit && last !== undefined
        ? encodeFavoriteCursor('products', { addedAt: last.added_key, id: last.id })
        : null,
  };
}

/** Добавить товар (идемпотентно). `false` — товара нет или он не виден (404). */
export async function addFavoriteProduct(
  db: Database,
  userId: string,
  productId: string,
): Promise<boolean> {
  const visible = await db
    .selectFrom('products as p')
    .select('p.id')
    .where('p.id', '=', productId)
    .where(productIsVisible('p'))
    .executeTakeFirst();
  if (visible === undefined) return false;
  await db
    .insertInto('favorite_products')
    .values({ user_id: userId, target_id: productId })
    .onConflict((oc) => oc.columns(['user_id', 'target_id']).doNothing())
    .execute();
  return true;
}

/** Убрать товар (идемпотентно). */
export async function removeFavoriteProduct(
  db: Database,
  userId: string,
  productId: string,
): Promise<void> {
  await db
    .deleteFrom('favorite_products')
    .where('user_id', '=', userId)
    .where('target_id', '=', productId)
    .execute();
}

export interface FavoriteSuppliersQuery {
  readonly userId: string;
  readonly q: string | undefined;
  readonly after: FavoriteKey | null;
  readonly limit: number;
}

/**
 * Избранные поставщики [9322]: только активные, поиск по имени (подстрока, регистр не важен),
 * без сортировки в UI — последние добавленные сначала. Аватар — `supplier-thumb`.
 */
export async function listFavoriteSuppliers(
  db: Database,
  imgproxy: ImgproxySigner,
  query: FavoriteSuppliersQuery,
): Promise<SupplierPage> {
  let select = db
    .selectFrom('favorite_suppliers as f')
    .innerJoin('suppliers as s', 's.id', 'f.target_id')
    .select([
      's.id',
      's.name',
      's.description',
      's.avatar_key',
      's.avatar_w',
      's.avatar_h',
      's.avatar_thumbhash',
      microsUtc('f.created_at').as('added_key'),
    ])
    .where('f.user_id', '=', query.userId)
    .where(supplierIsVisible('s'))
    .orderBy('f.created_at', 'desc')
    .orderBy('f.target_id', 'desc');
  if (query.q !== undefined) {
    select = select.where(sql<boolean>`strpos(lower(s.name), lower(${query.q})) > 0`);
  }
  if (query.after !== null) {
    select = select.where(
      sql<boolean>`(f.created_at, f.target_id) < (${query.after.addedAt}::timestamptz, ${query.after.id}::uuid)`,
    );
  }
  const rows = await select.limit(query.limit + 1).execute();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => supplierDto(imgproxy, row, 'supplier-thumb')),
    next_cursor:
      rows.length > query.limit && last !== undefined
        ? encodeFavoriteCursor('suppliers', { addedAt: last.added_key, id: last.id })
        : null,
  };
}

/** Добавить поставщика (идемпотентно). `false` — поставщика нет или он выключен (404). */
export async function addFavoriteSupplier(
  db: Database,
  userId: string,
  supplierId: string,
): Promise<boolean> {
  const visible = await db
    .selectFrom('suppliers as s')
    .select('s.id')
    .where('s.id', '=', supplierId)
    .where(supplierIsVisible('s'))
    .executeTakeFirst();
  if (visible === undefined) return false;
  await db
    .insertInto('favorite_suppliers')
    .values({ user_id: userId, target_id: supplierId })
    .onConflict((oc) => oc.columns(['user_id', 'target_id']).doNothing())
    .execute();
  return true;
}

/** Убрать поставщика (идемпотентно). */
export async function removeFavoriteSupplier(
  db: Database,
  userId: string,
  supplierId: string,
): Promise<void> {
  await db
    .deleteFrom('favorite_suppliers')
    .where('user_id', '=', userId)
    .where('target_id', '=', supplierId)
    .execute();
}
