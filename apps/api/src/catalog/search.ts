import type { ProductPage } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import { type RawBuilder, sql } from 'kysely';
import { encodeSearchCursor, type SearchKey, type SearchMode } from './cursor.ts';
import { type ProductCardRow, toProductCards } from './products.ts';
import { productIsVisible } from './visibility.ts';

// Поиск по товарам (§6.3, скрин 9319): только товары, от 2 символов (§19 п. 38), выдача —
// сетка карточек (`card`) по релевантности, keyset по (ранг, id).
//
// 1. Полнотекстовый: конфигурация `ru` (russian_stem + unaccent, миграция catalog), каждое слово
//    запроса — префикс (`'рубаш':*`), все слова обязательны (AND), ранг — `ts_rank` (см.
//    `RANK` — отклонение от §6.3). Веса: название A, описание B, имя поставщика C.
// 2. Имя поставщика (`supplier_tsv`) участвует ТОЛЬКО при доступе: иначе по имени поставщика
//    без подписки можно было бы вытащить его ассортимент [решение 5, §6.2 правило paywall 1].
// 3. Пустая выдача FTS — фолбэк `pg_trgm`: `word_similarity` запроса и `lower(title)` (опечатки,
//    обрывки слов), порог — `TRIGRAM_THRESHOLD`. Только название — фолбэк тоже не видит
//    поставщика.
//
// Пользовательский ввод не попадает в синтаксис tsquery: из запроса берутся только слова из
// букв и цифр, каждое — в кавычках, и строка передаётся параметром.

/** Сколько слов запроса учитываем: дальше — шум, а запрос дороже. */
export const SEARCH_MAX_TERMS = 8;

/**
 * Функция ранга. Отклонение от §6.3 («ранжирование ts_rank_cd») ради цели того же §6.3 —
 * p95 < 20 мс на 50 тыс. строк: ранг считается для каждого совпадения до сортировки, и на
 * частом слове (замер: 50 тыс. товаров, «платье» — 4,6 тыс. совпадений) `ts_rank_cd` занимает
 * 60 мс, `ts_rank` — 3,6 мс; весь запрос — 57 мс против 5,5 мс. Веса колонок (A/B/C) `ts_rank`
 * учитывает так же; теряется только близость слов друг к другу, для коротких названий
 * товаров это мало что меняет.
 */
const RANK = sql.raw('ts_rank');

/**
 * Порог `word_similarity` фолбэка. Значение pg_trgm по умолчанию (0,6) пропускает частые
 * опечатки в коротких словах: «плтье» → «платье» = 0,44, «джнсы» → «джинсы» = 0,44,
 * «рубащка» → «рубашка» = 0,5. Фолбэк срабатывает, только когда FTS не нашёл ничего, а выдача
 * отсортирована по сходству, поэтому шум ниже порога 0,6 уходит в конец. Подбирается на
 * реальном каталоге (k6, этап 7.1).
 */
export const TRIGRAM_THRESHOLD = 0.4;

const WORD = /[\p{L}\p{M}\p{N}]+/gu;

/** Слова запроса: буквы, диакритика и цифры в NFC и нижнем регистре, без повторов. */
export function searchTerms(q: string): string[] {
  const words = q.normalize('NFC').toLowerCase().match(WORD) ?? [];
  return [...new Set(words)].slice(0, SEARCH_MAX_TERMS);
}

/**
 * Префиксный tsquery из слов: `'плать':* & 'красн':*`. Стеммер применит `to_tsquery('ru', …)`,
 * стоп-слова он отбросит сам.
 */
export function prefixTsQuery(terms: readonly string[], operator: '&' | '|'): string {
  return terms.map((term) => `'${term}':*`).join(` ${operator} `);
}

export interface SearchQuery {
  readonly q: string;
  /** Есть ли у пользователя доступ: тогда ищем и по имени поставщика (§6.3). */
  readonly hasAccess: boolean;
  readonly after: SearchKey | null;
  readonly limit: number;
}

interface RankedRow extends ProductCardRow {
  readonly rank: number;
}

function afterRank(after: SearchKey | null): RawBuilder<boolean> {
  return after === null
    ? sql<boolean>`true`
    : sql<boolean>`(s.rank, s.id) < (${after.rank}::real, ${after.id}::uuid)`;
}

/** Страница полнотекстового поиска. */
async function ftsRows(
  db: Database,
  terms: readonly string[],
  hasAccess: boolean,
  after: SearchKey | null,
  limit: number,
): Promise<RankedRow[]> {
  const all = sql`to_tsquery('ru', ${prefixTsQuery(terms, '&')})`;
  let document: RawBuilder<unknown>;
  let match: RawBuilder<boolean>;
  if (hasAccess) {
    // Слова запроса могут быть и в названии, и в имени поставщика («платье модный дом»):
    // совпадение — объединённый документ `search_tsv || supplier_tsv` @@ запрос. Индекса по
    // объединению нет, поэтому условие разложено на части, каждая из которых идёт по GIN
    // (BitmapOr/BitmapAnd вместо Seq Scan; замер на 50 тыс. строк — 4 мс против 30 мс):
    // все слова в названии/описании, все слова в имени поставщика, или (смешанный запрос)
    // хотя бы одно слово там и там — с перепроверкой объединённого документа. Запрос —
    // только AND префиксов, поэтому объединение частей равно исходному условию.
    document = sql`(p.search_tsv || p.supplier_tsv)`;
    const parts = [sql<boolean>`p.search_tsv @@ ${all}`, sql<boolean>`p.supplier_tsv @@ ${all}`];
    if (terms.length > 1) {
      const any = sql`to_tsquery('ru', ${prefixTsQuery(terms, '|')})`;
      parts.push(
        sql<boolean>`(p.search_tsv @@ ${any} AND p.supplier_tsv @@ ${any} AND ${document} @@ ${all})`,
      );
    }
    match = sql<boolean>`(${sql.join(parts, sql` OR `)})`;
  } else {
    document = sql`p.search_tsv`;
    match = sql<boolean>`p.search_tsv @@ ${all}`;
  }
  const result = await sql<RankedRow>`
    SELECT s.id, s.title, s.price_rub, s.old_price_rub, s.is_hot, s.rank
    FROM (
      SELECT p.id, p.title, p.price_rub, p.old_price_rub, p.is_hot,
             ${RANK}(${document}, ${all}) AS rank
      FROM products p
      WHERE ${match} AND ${productIsVisible('p')}
    ) s
    WHERE ${afterRank(after)}
    ORDER BY s.rank DESC, s.id DESC
    LIMIT ${limit}
  `.execute(db);
  return result.rows;
}

/** Страница фолбэка по триграммам названия. */
async function trigramRows(
  db: Database,
  terms: readonly string[],
  after: SearchKey | null,
  limit: number,
): Promise<RankedRow[]> {
  const text = terms.join(' ');
  // Порог оператора `<%` (им пользуется GIN-индекс) — настройка сеанса; SET LOCAL живёт до
  // конца транзакции и не достаётся следующему запросу из пула.
  return db.transaction().execute(async (trx) => {
    await sql`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(TRIGRAM_THRESHOLD)}, true)`.execute(
      trx,
    );
    const result = await sql<RankedRow>`
      SELECT s.id, s.title, s.price_rub, s.old_price_rub, s.is_hot, s.rank
      FROM (
        SELECT p.id, p.title, p.price_rub, p.old_price_rub, p.is_hot,
               word_similarity(${text}, lower(p.title)) AS rank
        FROM products p
        WHERE ${text} <% lower(p.title) AND ${productIsVisible('p')}
      ) s
      WHERE ${afterRank(after)}
      ORDER BY s.rank DESC, s.id DESC
      LIMIT ${limit}
    `.execute(trx);
    return result.rows;
  });
}

/**
 * Поиск товаров. Режим следующей страницы задаёт курсор: если первая страница пришла из
 * фолбэка, дальше листается фолбэк.
 */
export async function searchProducts(
  db: Database,
  imgproxy: ImgproxySigner,
  query: SearchQuery,
): Promise<ProductPage> {
  const terms = searchTerms(query.q);
  if (terms.length === 0) return { items: [], next_cursor: null };

  let mode: SearchMode = query.after?.mode ?? 'fts';
  let rows: RankedRow[] = [];
  if (mode === 'fts') {
    rows = await ftsRows(db, terms, query.hasAccess, query.after, query.limit + 1);
  }
  // Фолбэк — только когда полнотекстовый поиск не нашёл ничего (первая страница пуста).
  if (mode === 'trgm' || (rows.length === 0 && query.after === null)) {
    mode = 'trgm';
    rows = await trigramRows(db, terms, query.after, query.limit + 1);
  }

  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: await toProductCards(db, imgproxy, page, 'card'),
    next_cursor:
      rows.length > query.limit && last !== undefined
        ? encodeSearchCursor({ mode, rank: last.rank, id: last.id })
        : null,
  };
}
