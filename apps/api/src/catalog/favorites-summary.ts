import type { FavoriteCounts, FavoritesSummary } from '@tema/contracts';
import type { Database } from '@tema/db';
import { productIsVisible, supplierIsVisible } from './visibility.ts';

/**
 * Наборы id и счётчики избранного для bootstrap (§6.1 п. 2): клиент сам ставит сердца в общих
 * кэшированных списках, бейдж нав-бара = `total` = товары + поставщики [9321/9322]. Считаются
 * только видимые записи — как в списках избранного. Без доступа избранные поставщики не
 * отдаются ни в каком виде (правило paywall 1): пустой набор и 0.
 */
export async function loadFavoritesSummary(
  db: Database,
  userId: string,
  hasAccess: boolean,
): Promise<FavoritesSummary> {
  const [products, suppliers] = await Promise.all([
    db
      .selectFrom('favorite_products as f')
      .innerJoin('products', 'products.id', 'f.target_id')
      .select('f.target_id')
      .where('f.user_id', '=', userId)
      .where(productIsVisible('products'))
      .orderBy('f.created_at', 'desc')
      .orderBy('f.target_id')
      .execute(),
    hasAccess
      ? db
          .selectFrom('favorite_suppliers as f')
          .innerJoin('suppliers', 'suppliers.id', 'f.target_id')
          .select('f.target_id')
          .where('f.user_id', '=', userId)
          .where(supplierIsVisible('suppliers'))
          .orderBy('f.created_at', 'desc')
          .orderBy('f.target_id')
          .execute()
      : Promise.resolve([]),
  ]);
  return {
    products: products.length,
    suppliers: suppliers.length,
    total: products.length + suppliers.length,
    product_ids: products.map((row) => row.target_id),
    supplier_ids: suppliers.map((row) => row.target_id),
  };
}

/**
 * Только счётчики — ответ `PUT`/`DELETE` избранного (бейдж нав-бара, §6.1 п. 2). Те же
 * правила, что у наборов в bootstrap: видимые записи, поставщики — только с доступом.
 */
export async function loadFavoriteCounts(
  db: Database,
  userId: string,
  hasAccess: boolean,
): Promise<FavoriteCounts> {
  const [products, suppliers] = await Promise.all([
    db
      .selectFrom('favorite_products as f')
      .innerJoin('products', 'products.id', 'f.target_id')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('f.user_id', '=', userId)
      .where(productIsVisible('products'))
      .executeTakeFirstOrThrow(),
    hasAccess
      ? db
          .selectFrom('favorite_suppliers as f')
          .innerJoin('suppliers', 'suppliers.id', 'f.target_id')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .where('f.user_id', '=', userId)
          .where(supplierIsVisible('suppliers'))
          .executeTakeFirstOrThrow()
      : Promise.resolve({ count: 0 }),
  ]);
  const productCount = Number(products.count);
  const supplierCount = Number(suppliers.count);
  return {
    products: productCount,
    suppliers: supplierCount,
    total: productCount + supplierCount,
  };
}
