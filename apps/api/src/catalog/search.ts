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
//    поставщика. Всегда через GIN-индекс и не больше `TRIGRAM_CANDIDATES_MAX` совпадений
//    (отклонение от полноты ради p95 < 20 мс того же §6.3).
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

/**
 * Сколько совпадений фолбэка ранжируется. Цена фолбэка — `word_similarity` на каждое
 * совпадение (проверка GIN-кандидата и ранг), а опечатка в частом слове («плтье») совпадает
 * с тысячами названий. Замер на 50 тыс. товаров («платье» в 15 % названий — 7,5 тыс.
 * совпадений): весь набор — 70 мс в БД при цели §6.3 «p95 < 20 мс»; первые 1000 — 12 мс;
 * первые 500 — 7–11 мс. При меньшем числе совпадений выдача полная. Отклонение от полноты
 * выдачи ради цели того же §6.3: у совпадений с частым словом почти одинаковое сходство, и
 * первые 30 из 500 мало отличаются от первых 30 из всех.
 * [уточнить] Значение подбирается на реальном каталоге вместе с порогом (k6, этап 7.1).
 */
export const TRIGRAM_CANDIDATES_MAX = 500;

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

export interface RankedRow extends ProductCardRow {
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

// Фолбэк по триграммам названия.
// - Совпадения (`matches`) выбираются ТОЛЬКО условием `<%`, а настройки сеанса запрещают
//   Seq Scan и обычный Index Scan: единственный путь к товарам без запрещённых узлов — Bitmap
//   Index Scan по GIN `products_title_trgm_idx` (PostgreSQL 18 сначала сравнивает планы по
//   числу запрещённых узлов, потом по цене). Одного enable_seqscan = off мало: планировщик
//   занижает цену `word_similarity` на строку и уходит в полный обход другого индекса или
//   (без запрета) в Seq Scan — ревью этапа 1: 275 мс на опечатке частого слова. Условие
//   видимости стоит уровнем выше, иначе `status = 'published'` открыл бы путь через skip scan
//   индексов по (category_id, status, …).
// - Кандидаты — первые TRIGRAM_CANDIDATES_MAX видимых совпадений: CTE вычисляется лениво, и
//   LIMIT обрывает Bitmap Heap Scan — чтение строк товаров и перепроверку `<%` с
//   `word_similarity`. Сам Bitmap Index Scan по GIN строит битовую карту всех совпадений
//   целиком (дёшево, но растёт с их числом), LIMIT его не сокращает. Ранг и keyset — только по
//   кандидатам.
// - Набор кандидатов у всех страниц один и тот же: непараллельный Bitmap Heap Scan отдаёт
//   строки в физическом порядке (по блокам), поэтому листание по (ранг, id) не теряет и не
//   повторяет. Параллельный план (Gather) этот порядок ломает: строки от процессов приходят
//   вперемешку, и первые 500 у страниц разные — поэтому max_parallel_workers_per_gather = 0.
//   ORDER BY перед LIMIT тоже дал бы стабильный набор, но перепроверял бы все совпадения:
//   замер ревью этапа 1 (60 тыс. товаров, 8,6 тыс. совпадений опечатки) — 47 мс против 6 мс.
// - Настройки — через set_config(…, true), то есть SET LOCAL: живут до конца транзакции и не
//   достаются следующему запросу из пула. Малые таблицы видимости (поставщики, категории)
//   читаются bitmap-сканами по PK — замер на 50 тыс. товаров: 8–11 мс на весь запрос.

/** Настройки сеанса фолбэка в текущей транзакции (экспорт — для теста плана). */
export async function applyTrigramSettings(trx: Database): Promise<void> {
  await sql`
    SELECT set_config('pg_trgm.word_similarity_threshold', ${String(TRIGRAM_THRESHOLD)}, true),
           set_config('enable_seqscan', 'off', true),
           set_config('enable_indexscan', 'off', true),
           set_config('max_parallel_workers_per_gather', '0', true)
  `.execute(trx);
}

/** Запрос страницы фолбэка (экспорт — для теста плана: EXPLAIN того же запроса). */
export function trigramQuery(
  text: string,
  after: SearchKey | null,
  limit: number,
): RawBuilder<RankedRow> {
  return sql<RankedRow>`
    WITH matches AS MATERIALIZED (
      SELECT p.id, p.title, p.price_rub, p.old_price_rub, p.is_hot,
             p.status, p.supplier_id, p.category_id
      FROM products p
      WHERE ${text} <% lower(p.title)
    ),
    candidates AS MATERIALIZED (
      SELECT m.id, m.title, m.price_rub, m.old_price_rub, m.is_hot
      FROM matches m
      WHERE ${productIsVisible('m')}
      LIMIT ${TRIGRAM_CANDIDATES_MAX}
    )
    SELECT s.id, s.title, s.price_rub, s.old_price_rub, s.is_hot, s.rank
    FROM (
      SELECT c.id, c.title, c.price_rub, c.old_price_rub, c.is_hot,
             word_similarity(${text}, lower(c.title)) AS rank
      FROM candidates c
    ) s
    WHERE ${afterRank(after)}
    ORDER BY s.rank DESC, s.id DESC
    LIMIT ${limit}
  `;
}

/** Страница фолбэка по триграммам названия. */
async function trigramRows(
  db: Database,
  terms: readonly string[],
  after: SearchKey | null,
  limit: number,
): Promise<RankedRow[]> {
  return db.transaction().execute(async (trx) => {
    await applyTrigramSettings(trx);
    const result = await trigramQuery(terms.join(' '), after, limit).execute(trx);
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
