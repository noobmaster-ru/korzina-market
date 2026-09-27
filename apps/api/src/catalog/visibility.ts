import { type RawBuilder, sql } from 'kysely';

// Что из каталога видно в Mini App — одно правило для всех выдач (списки, поиск, «Акции»,
// «Горячие», товар, избранное и его счётчики в bootstrap). Админка видит всё.
//
// Товар виден, если он опубликован, его поставщик активен и активны подкатегория и её
// корневая категория. [уточнить] В плане правило явно не сформулировано (§9 перечисляет только
// флаги `status`, `is_active`); выключенный поставщик или категория скрывают свои товары.

/**
 * Условие видимости товара для `.where(...)`. `alias` — имя таблицы `products` в запросе.
 * EXISTS-подзапросы планировщик превращает в semi-join по PK.
 */
export function productIsVisible(alias = 'products'): RawBuilder<boolean> {
  const product = (column: string) => sql.ref(`${alias}.${column}`);
  return sql<boolean>`(
    ${product('status')} = 'published'
    AND EXISTS (
      SELECT 1 FROM suppliers vs WHERE vs.id = ${product('supplier_id')} AND vs.is_active
    )
    AND EXISTS (
      SELECT 1 FROM categories vc JOIN categories vr ON vr.id = vc.parent_id
      WHERE vc.id = ${product('category_id')} AND vc.is_active AND vr.is_active
    )
  )`;
}

/** Поставщик виден (с доступом, §6.2): `is_active`. */
export function supplierIsVisible(alias = 'suppliers'): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(`${alias}.is_active`)}`;
}
