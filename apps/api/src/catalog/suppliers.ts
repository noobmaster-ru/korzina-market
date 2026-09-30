import {
  type ContactDto,
  type ProductPage,
  type ProductSort,
  type SupplierDto,
  type SupplierPage,
  TOP_SUPPLIERS_LIMIT,
  type TopSuppliersResponse,
} from '@tema/contracts';
import type { Database } from '@tema/db';
import { supplierIsVisible } from '@tema/db';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import { encodeSupplierCursor, type ProductKey } from './cursor.ts';
import { photoDto } from './photos.ts';
import { listProductCards } from './products.ts';

// Поставщики [9314–9317], их контакты [9303] и «ТОП поставщики недели» на главной [9453]. Все
// выдачи здесь — только с доступом: хук доступа отвечает 402 раньше, чем вызывается обработчик
// (§6.2, правила paywall 1, 5). Ответы, кроме контактов, одинаковы для всех пользователей с
// доступом и кэшируются общими.

/** Колонки поставщика для DTO. */
const SUPPLIER_COLUMNS = [
  's.id',
  's.name',
  's.description',
  's.avatar_key',
  's.avatar_w',
  's.avatar_h',
  's.avatar_thumbhash',
] as const;

interface SupplierRow {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly avatar_key: string | null;
  readonly avatar_w: number | null;
  readonly avatar_h: number | null;
  readonly avatar_thumbhash: Buffer | null;
}

/** Строка → DTO. Аватар: `supplier-thumb` в списках, `supplier-hero` на странице (§5.4). */
export function supplierDto(
  imgproxy: ImgproxySigner,
  row: SupplierRow,
  preset: ImgproxyPreset,
): SupplierDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    avatar: photoDto(
      imgproxy,
      {
        key: row.avatar_key,
        width: row.avatar_w,
        height: row.avatar_h,
        thumbhash: row.avatar_thumbhash,
      },
      preset,
    ),
  };
}

export interface SupplierListQuery {
  /** Корневые категории фильтра [9315]; логика ИЛИ (§19 п. 34), пусто — все. */
  readonly categoryIds: readonly string[];
  /** id последнего поставщика предыдущей страницы (из курсора). */
  readonly afterId: string | null;
  readonly limit: number;
}

/**
 * Список поставщиков [9314]: активные, порядок `sort_order`, затем имя (§19 п. 36), id —
 * хвост keyset. Если поставщика из курсора уже нет (удалён между страницами), список
 * заканчивается: продолжить без его ключа сортировки нельзя.
 */
export async function listSuppliers(
  db: Database,
  imgproxy: ImgproxySigner,
  query: SupplierListQuery,
): Promise<SupplierPage> {
  let select = db
    .selectFrom('suppliers as s')
    .select(SUPPLIER_COLUMNS)
    .where(supplierIsVisible('s'))
    .orderBy('s.sort_order')
    .orderBy('s.name')
    .orderBy('s.id');
  if (query.categoryIds.length > 0) {
    select = select.where(({ exists, selectFrom }) =>
      exists(
        selectFrom('supplier_categories as sc')
          .select('sc.supplier_id')
          .whereRef('sc.supplier_id', '=', 's.id')
          .where('sc.category_id', 'in', [...query.categoryIds]),
      ),
    );
  }
  if (query.afterId !== null) {
    const anchor = await db
      .selectFrom('suppliers')
      .select(['sort_order', 'name', 'id'])
      .where('id', '=', query.afterId)
      .executeTakeFirst();
    if (anchor === undefined) return { items: [], next_cursor: null };
    select = select.where(
      sql<boolean>`(s.sort_order, s.name, s.id) > (${anchor.sort_order}::integer, ${anchor.name}::text, ${anchor.id}::uuid)`,
    );
  }
  const rows = await select.limit(query.limit + 1).execute();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => supplierDto(imgproxy, row, 'supplier-thumb')),
    next_cursor:
      rows.length > query.limit && last !== undefined ? encodeSupplierCursor(last.id) : null,
  };
}

/**
 * «ТОП поставщики недели» на главной [9453]: видимые поставщики с флагом `is_top` (ставит
 * модератор, этап 6.5), первые `TOP_SUPPLIERS_LIMIT` в порядке списка [9314] — `sort_order`, имя,
 * id (§19 п. 36). Индекс — `suppliers_top_idx` (миграция 20261001100000). Аватар —
 * `supplier-thumb`, как в списке.
 */
export async function listTopSuppliers(
  db: Database,
  imgproxy: ImgproxySigner,
): Promise<TopSuppliersResponse> {
  const rows = await db
    .selectFrom('suppliers as s')
    .select(SUPPLIER_COLUMNS)
    .where(sql<boolean>`s.is_top`)
    .where(supplierIsVisible('s'))
    .orderBy('s.sort_order')
    .orderBy('s.name')
    .orderBy('s.id')
    .limit(TOP_SUPPLIERS_LIMIT)
    .execute();
  return { items: rows.map((row) => supplierDto(imgproxy, row, 'supplier-thumb')) };
}

/** Шапка страницы поставщика [9317] (`supplier-hero`). `null` — нет или выключен. */
export async function loadSupplier(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
): Promise<SupplierDto | null> {
  const row = await db
    .selectFrom('suppliers as s')
    .select(SUPPLIER_COLUMNS)
    .where('s.id', '=', id)
    .where(supplierIsVisible('s'))
    .executeTakeFirst();
  return row === undefined ? null : supplierDto(imgproxy, row, 'supplier-hero');
}

async function supplierVisible(db: Database, id: string): Promise<boolean> {
  const row = await db
    .selectFrom('suppliers as s')
    .select('s.id')
    .where('s.id', '=', id)
    .where(supplierIsVisible('s'))
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * Ассортимент [9317]: видимые товары поставщика, новые сначала — сортировки в UI нет (§6.2).
 * `null` — поставщика нет или он выключен (404).
 */
export async function listSupplierProducts(
  db: Database,
  imgproxy: ImgproxySigner,
  query: { readonly supplierId: string; readonly after: ProductKey | null; readonly limit: number },
): Promise<ProductPage | null> {
  if (!(await supplierVisible(db, query.supplierId))) return null;
  const sort: ProductSort = 'new';
  return listProductCards(db, imgproxy, {
    filter: sql<boolean>`p.supplier_id = ${query.supplierId}`,
    sort,
    after: query.after,
    limit: query.limit,
    preset: 'card',
  });
}

/**
 * Контакты для шторки [9303] и запись в журнал `contact_reveals` (§6.4: по умолчанию только
 * журнал и алерт при аномалии, лимитов нет — §19 п. 18). Не кэшируются: каждое открытие —
 * запись в журнале. `null` — поставщика нет или он выключен (404).
 */
export async function revealSupplierContacts(
  db: Database,
  userId: string,
  supplierId: string,
): Promise<ContactDto[] | null> {
  return db.transaction().execute(async (trx) => {
    if (!(await supplierVisible(trx, supplierId))) return null;
    const contacts = await trx
      .selectFrom('supplier_contacts')
      .select(['type', 'value'])
      .where('supplier_id', '=', supplierId)
      .orderBy('sort_order')
      .orderBy('id')
      .execute();
    await trx
      .insertInto('contact_reveals')
      .values({ user_id: userId, supplier_id: supplierId })
      .execute();
    return contacts;
  });
}
