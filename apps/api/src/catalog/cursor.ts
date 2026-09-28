import { type CursorValue, decodeCursor, encodeCursor, type ProductSort } from '@tema/contracts';
import { ApiError } from '../errors.ts';

// Keyset-курсоры списков Mini App (§6.2: keyset, ≤ 30 на страницу). Формат для клиента
// непрозрачен (base64url JSON, @tema/contracts): первым элементом — вид курсора, чтобы курсор
// одной выдачи или сортировки не приняли за курсор другой (→ 400).
//
// Время в курсоре — строка с микросекундами: `timestamptz` точнее `Date` в JS, и курсор из
// миллисекунд пропускал бы или повторял товары, опубликованные в одну миллисекунду.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `to_char(… AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`, см. `MICROS_UTC`. */
const TIMESTAMP_US = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function invalidCursor(): never {
  throw new ApiError('bad_request', 'Некорректный курсор');
}

function values(cursor: string): CursorValue[] {
  return decodeCursor(cursor) ?? invalidCursor();
}

function uuid(value: CursorValue | undefined): string {
  return typeof value === 'string' && UUID.test(value) ? value : invalidCursor();
}

function timestamp(value: CursorValue | undefined): string {
  return typeof value === 'string' && TIMESTAMP_US.test(value) ? value : invalidCursor();
}

function integer(value: CursorValue | undefined): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : invalidCursor();
}

function finite(value: CursorValue | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : invalidCursor();
}

// ─── Товары: «Новинки», «Дешевле», «Дороже» [9320] ─────────────────────────

export type ProductKey =
  | { readonly sort: 'new'; readonly publishedAt: string; readonly id: string }
  | {
      readonly sort: 'price_asc' | 'price_desc';
      readonly price: number;
      readonly id: string;
    };

/** Поля строки, из которых строится курсор товара. */
export interface ProductKeyRow {
  readonly id: string;
  readonly price_rub: number;
  /** `published_at` в формате `TIMESTAMP_US`. */
  readonly published_key: string;
}

export function encodeProductCursor(sort: ProductSort, row: ProductKeyRow): string {
  return encodeCursor(
    sort === 'new' ? [sort, row.published_key, row.id] : [sort, row.price_rub, row.id],
  );
}

/** Курсор под сортировку `sort`; курсор другой сортировки — 400. */
export function decodeProductCursor(
  cursor: string | undefined,
  sort: ProductSort,
): ProductKey | null {
  if (cursor === undefined) return null;
  const [kind, key, id, ...rest] = values(cursor);
  if (kind !== sort || rest.length > 0) invalidCursor();
  return sort === 'new'
    ? { sort, publishedAt: timestamp(key), id: uuid(id) }
    : { sort, price: integer(key), id: uuid(id) };
}

// ─── Поиск: релевантность FTS или фолбэк pg_trgm (§6.3) ───────────────────

export type SearchMode = 'fts' | 'trgm';

export interface SearchKey {
  readonly mode: SearchMode;
  /** `ts_rank_cd` или `word_similarity` последней строки (float4). */
  readonly rank: number;
  readonly id: string;
}

export function encodeSearchCursor(key: SearchKey): string {
  return encodeCursor([key.mode, key.rank, key.id]);
}

export function decodeSearchCursor(cursor: string | undefined): SearchKey | null {
  if (cursor === undefined) return null;
  const [mode, rank, id, ...rest] = values(cursor);
  if ((mode !== 'fts' && mode !== 'trgm') || rest.length > 0) invalidCursor();
  return { mode, rank: finite(rank), id: uuid(id) };
}

// ─── Поставщики: `sort_order`, имя, id (§19 п. 36) ─────────────────────────
// Имя (до 200 символов, с emoji) в курсор не кладём — он ограничен 512 символами. Курсор —
// id последнего поставщика, ключ сортировки сервер читает по нему.

export function encodeSupplierCursor(id: string): string {
  return encodeCursor(['supplier', id]);
}

export function decodeSupplierCursor(cursor: string | undefined): string | null {
  if (cursor === undefined) return null;
  const [kind, id, ...rest] = values(cursor);
  if (kind !== 'supplier' || rest.length > 0) invalidCursor();
  return uuid(id);
}

// ─── Избранное по времени добавления: поставщики [9322], «Новинки» товаров [9321] ───

/** Список избранного: у каждого свой вид курсора, курсор одного другому не подойдёт (400). */
export type FavoriteList = 'suppliers' | 'products';

const FAVORITE_CURSOR_KINDS = {
  suppliers: 'favorite',
  products: 'favorite_product',
} as const satisfies Record<FavoriteList, string>;

export interface FavoriteKey {
  /** `favorite_*.created_at` в формате `TIMESTAMP_US`. */
  readonly addedAt: string;
  readonly id: string;
}

export function encodeFavoriteCursor(list: FavoriteList, key: FavoriteKey): string {
  return encodeCursor([FAVORITE_CURSOR_KINDS[list], key.addedAt, key.id]);
}

export function decodeFavoriteCursor(
  list: FavoriteList,
  cursor: string | undefined,
): FavoriteKey | null {
  if (cursor === undefined) return null;
  const [kind, addedAt, id, ...rest] = values(cursor);
  if (kind !== FAVORITE_CURSOR_KINDS[list] || rest.length > 0) invalidCursor();
  return { addedAt: timestamp(addedAt), id: uuid(id) };
}
