import type { ProductCardDto, ProductDetailDto, ProductPage, ProductSort } from '@tema/contracts';
import type { Database } from '@tema/db';
import { productIsVisible } from '@tema/db';
import { discountPercent } from '@tema/domain';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';
import { type RawBuilder, sql } from 'kysely';
import { encodeProductCursor, type ProductKey } from './cursor.ts';
import { loadProductPhotos } from './photos.ts';

// Списки товаров Mini App (§6.2): подкатегория и «Все товары», «Акции», «Горячие», ассортимент
// поставщика, избранное. Все — keyset по сортировке [9320] и только видимые товары
// (@tema/db, visibility.ts). Пользовательских полей нет: ответы общие и кэшируются (§6.4).

/** `timestamptz` строкой с микросекундами в UTC — ключ курсора (./cursor.ts), например `p.published_at`. */
export function microsUtc(column: string): RawBuilder<string> {
  return sql<string>`to_char(${sql.ref(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

/** Поля карточки товара из БД. */
export interface ProductCardRow {
  readonly id: string;
  readonly title: string;
  readonly price_rub: number;
  readonly old_price_rub: number | null;
  readonly is_hot: boolean;
}

/** Строки → карточки (фото — одним запросом на страницу). */
export async function toProductCards(
  db: Database,
  imgproxy: ImgproxySigner,
  rows: readonly ProductCardRow[],
  preset: ImgproxyPreset,
): Promise<ProductCardDto[]> {
  const photos = await loadProductPhotos(
    db,
    imgproxy,
    rows.map((row) => row.id),
    preset,
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    price: row.price_rub,
    old_price: row.old_price_rub,
    discount_percent: discountPercent(row.price_rub, row.old_price_rub),
    is_hot: row.is_hot,
    images: photos.get(row.id) ?? [],
  }));
}

/** Условие выборки поверх видимости: подкатегория, «Акции», поставщик, избранное. */
export type ProductFilter = RawBuilder<boolean>;

export interface ProductListQuery {
  /** Условие по таблице `products as p`. */
  readonly filter: ProductFilter;
  readonly sort: ProductSort;
  /** Ключ последней строки предыдущей страницы (из курсора). */
  readonly after: ProductKey | null;
  readonly limit: number;
  readonly preset: ImgproxyPreset;
}

/** Условие keyset «после строки `after`» в порядке сортировки. */
function afterCondition(after: ProductKey): RawBuilder<boolean> {
  switch (after.sort) {
    case 'new':
      return sql<boolean>`(p.published_at, p.id) < (${after.publishedAt}::timestamptz, ${after.id}::uuid)`;
    case 'price_asc':
      return sql<boolean>`(p.price_rub, p.id) > (${after.price}::bigint, ${after.id}::uuid)`;
    case 'price_desc':
      return sql<boolean>`(p.price_rub, p.id) < (${after.price}::bigint, ${after.id}::uuid)`;
  }
}

/**
 * Страница карточек товаров. Порядок [9320]: «Новинки» — `published_at DESC, id DESC`,
 * «Дешевле» — `price ASC, id ASC`, «Дороже» — `price DESC, id DESC`; id — хвост keyset для
 * равных значений. Совпадает с индексами §9 (`products_category_*_idx`).
 */
export async function listProductCards(
  db: Database,
  imgproxy: ImgproxySigner,
  query: ProductListQuery,
): Promise<ProductPage> {
  let select = db
    .selectFrom('products as p')
    .select([
      'p.id',
      'p.title',
      'p.price_rub',
      'p.old_price_rub',
      'p.is_hot',
      microsUtc('p.published_at').as('published_key'),
    ])
    .where(productIsVisible('p'))
    .where(query.filter);
  if (query.after !== null) {
    if (query.after.sort !== query.sort) throw new Error('курсор другой сортировки');
    select = select.where(afterCondition(query.after));
  }
  switch (query.sort) {
    case 'new':
      select = select.orderBy('p.published_at', 'desc').orderBy('p.id', 'desc');
      break;
    case 'price_asc':
      select = select.orderBy('p.price_rub', 'asc').orderBy('p.id', 'asc');
      break;
    case 'price_desc':
      select = select.orderBy('p.price_rub', 'desc').orderBy('p.id', 'desc');
      break;
  }
  const rows = await select.limit(query.limit + 1).execute();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: await toProductCards(db, imgproxy, page, query.preset),
    next_cursor:
      rows.length > query.limit && last !== undefined
        ? encodeProductCursor(query.sort, last)
        : null,
  };
}

/**
 * Страница товара [9301–9302]: галерея (`gallery`), цены, описание и `supplier {id, name}` —
 * имя поставщика видно и без доступа (§19 п. 17), id нужен для контактов и страницы
 * поставщика (§6.2). `null` — товара нет или он не виден.
 */
export async function loadProductDetail(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
): Promise<ProductDetailDto | null> {
  const row = await db
    .selectFrom('products as p')
    .innerJoin('suppliers as s', 's.id', 'p.supplier_id')
    .select([
      'p.id',
      'p.title',
      'p.description',
      'p.price_rub',
      'p.old_price_rub',
      'p.is_hot',
      's.id as supplier_id',
      's.name as supplier_name',
    ])
    .where('p.id', '=', id)
    .where(productIsVisible('p'))
    .executeTakeFirst();
  if (row === undefined) return null;
  const photos = await loadProductPhotos(db, imgproxy, [row.id], 'gallery');
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    price: row.price_rub,
    old_price: row.old_price_rub,
    discount_percent: discountPercent(row.price_rub, row.old_price_rub),
    is_hot: row.is_hot,
    images: photos.get(row.id) ?? [],
    supplier: { id: row.supplier_id, name: row.supplier_name },
  };
}
