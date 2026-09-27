import { decodeCursor, type ProductPage, productPageSchema } from '@tema/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTrigramSettings,
  prefixTsQuery,
  searchTerms,
  TRIGRAM_CANDIDATES_MAX,
  trigramQuery,
} from '../../src/catalog/search.ts';
import { createTestContext, type TestContext } from '../helpers.ts';
import {
  call,
  collectPages,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
  withQuery,
} from './fixtures.ts';

// Поиск (§6.3, скрин 9319): FTS `ru` с префиксами и морфологией, ранг ts_rank, фолбэк
// pg_trgm при пустой выдаче (через GIN-индекс, не больше TRIGRAM_CANDIDATES_MAX совпадений),
// имя поставщика — только с доступом, от 2 символов (§19 п. 38).

let ctx: TestContext;
let guest: SignedIn;
let subscriber: SignedIn;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  await relaxRateLimits(ctx.db);
  const db = ctx.db;
  const root = await insertCategory(db, 'Одежда', null);
  const shirts = await insertCategory(db, 'Рубашки', root);
  const dresses = await insertCategory(db, 'Платья', root);
  const bags = await insertCategory(db, 'Сумки', root);
  ids.quasar = await insertSupplier(db, { name: 'Ателье Квазар' });
  ids.other = await insertSupplier(db, { name: 'Бутик Лето' });
  const quasar = ids.quasar;
  const other = ids.other;

  ids.linen = await insertProduct(db, {
    title: 'Рубашка льняная',
    description: 'Лёгкая летняя',
    supplierId: quasar,
    categoryId: shirts,
    price: 300_000,
  });
  ids.kids = await insertProduct(db, {
    title: 'Рубашки детские',
    supplierId: other,
    categoryId: shirts,
    price: 150_000,
  });
  ids.evening = await insertProduct(db, {
    title: 'Платье вечернее',
    description: 'В пол',
    supplierId: other,
    categoryId: dresses,
    price: 900_000,
  });
  // «платье» только в описании: ранг ниже, чем у совпадения в названии (вес B против A).
  ids.hoodie = await insertProduct(db, {
    title: 'Худи оверсайз',
    description: 'Носить с платьем или джинсами',
    supplierId: other,
    categoryId: dresses,
    price: 400_000,
  });
  ids.tree = await insertProduct(db, {
    title: 'Ёлочная игрушка',
    supplierId: other,
    categoryId: dresses,
    price: 50_000,
  });
  ids.bag = await insertProduct(db, {
    title: 'Сумка кожаная',
    supplierId: quasar,
    categoryId: bags,
    price: 700_000,
  });
  ids.draft = await insertProduct(db, {
    title: 'Рубашка черновик',
    supplierId: other,
    categoryId: shirts,
    price: 1,
    status: 'draft',
  });
  for (let index = 1; index <= 5; index++) {
    ids[`sale${index}`] = await insertProduct(db, {
      title: `Сарафан летний №${index}`,
      supplierId: other,
      categoryId: dresses,
      price: 100_000 + index,
    });
  }

  guest = await signIn(ctx);
  subscriber = await signIn(ctx, { access: true });
});

afterAll(async () => {
  await ctx?.close();
});

async function search(user: SignedIn, q: string, extra: Record<string, string | number> = {}) {
  const response = await call(ctx, user.token, 'GET', withQuery('/api/v1/search', { q, ...extra }));
  expect(response.statusCode, response.body).toBe(200);
  return productPageSchema.parse(response.json());
}

const ids_ = (page: ProductPage) => page.items.map((item) => item.id);

describe('запрос → tsquery', () => {
  it('только слова из букв и цифр, в кавычках, без повторов — синтаксис tsquery не пробить', () => {
    expect(searchTerms("Платье & | ! ( ) : * ' <-> плАтье 42")).toEqual(['платье', '42']);
    expect(prefixTsQuery(['платье', '42'], '&')).toBe("'платье':* & '42':*");
    expect(searchTerms('!!! ???')).toEqual([]);
  });
});

describe('GET /v1/search', () => {
  it('морфология: «рубашками» находит «Рубашка» и «Рубашки», черновик не виден', async () => {
    const page = await search(guest, 'рубашками');
    expect(new Set(ids_(page))).toEqual(new Set([ids.linen, ids.kids]));
  });

  it('префикс: «руба» — по мере ввода', async () => {
    const page = await search(guest, 'руба');
    expect(new Set(ids_(page))).toEqual(new Set([ids.linen, ids.kids]));
  });

  it('ё = е: «елочная» находит «Ёлочная игрушка»', async () => {
    expect(ids_(await search(guest, 'елочная'))).toEqual([ids.tree]);
  });

  it('все слова обязательны; ранг: название выше описания', async () => {
    expect(ids_(await search(guest, 'рубашка льняная'))).toEqual([ids.linen]);
    // «платье» в названии вечернего и в описании худи.
    expect(ids_(await search(guest, 'платье'))).toEqual([ids.evening, ids.hoodie]);
  });

  it('спецсимволы tsquery в запросе не ломают поиск', async () => {
    expect(ids_(await search(guest, "платье & | ! ( ) : * '"))).toEqual([ids.evening, ids.hoodie]);
    expect((await search(guest, '!!!')).items).toEqual([]);
    expect((await search(guest, "'):*")).items).toEqual([]);
  });

  it('пустая выдача FTS → фолбэк pg_trgm по названию (опечатки)', async () => {
    expect(ids_(await search(guest, 'плтье'))).toEqual([ids.evening]);
    expect(ids_(await search(guest, 'сумкаа'))).toEqual([ids.bag]);
    // Ничего похожего — пусто.
    expect((await search(guest, 'велосипед')).items).toEqual([]);
  });

  it('меньше 2 символов (после trim) — 400 (§19 п. 38)', async () => {
    for (const q of ['р', '  р  ', '']) {
      const response = await call(ctx, guest.token, 'GET', withQuery('/api/v1/search', { q }));
      expect(response.statusCode, JSON.stringify(q)).toBe(400);
    }
  });

  it('keyset по страницам: те же товары и порядок, что одной страницей', async () => {
    const whole = await search(guest, 'сарафан');
    expect(whole.items).toHaveLength(5);
    const paged = await collectPages(async (cursor) =>
      search(guest, 'сарафан', cursor === null ? { limit: 2 } : { limit: 2, cursor }),
    );
    expect(paged.pages).toBe(3);
    expect(ids_({ items: paged.items, next_cursor: null })).toEqual(ids_(whole));
  });

  it('фолбэк листается фолбэком: курсор помнит режим', async () => {
    const first = await search(guest, 'сарафн', { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(decodeCursor(first.next_cursor ?? '')?.[0]).toBe('trgm');
    const paged = await collectPages(async (cursor) =>
      search(guest, 'сарафн', cursor === null ? { limit: 2 } : { limit: 2, cursor }),
    );
    expect(new Set(paged.items.map((item) => item.id)).size).toBe(5);
  });

  it('битый курсор — 400', async () => {
    const response = await call(
      ctx,
      guest.token,
      'GET',
      withQuery('/api/v1/search', { q: 'платье', cursor: 'WyJ4Il0' }),
    );
    expect(response.statusCode).toBe(400);
  });
});

describe('имя поставщика в поиске — только с доступом (§6.3, решение 5)', () => {
  it('без доступа по имени поставщика его товары не находятся', async () => {
    expect((await search(guest, 'Квазар')).items).toEqual([]);
    expect((await search(guest, 'квазар сумка')).items).not.toContainEqual(
      expect.objectContaining({ id: ids.linen }),
    );
  });

  it('с доступом — находятся, в том числе вместе со словами названия', async () => {
    expect(new Set(ids_(await search(subscriber, 'Квазар')))).toEqual(
      new Set([ids.linen, ids.bag]),
    );
    expect(ids_(await search(subscriber, 'квазар сумка'))).toEqual([ids.bag]);
    // Все слова — в имени поставщика.
    expect(new Set(ids_(await search(subscriber, 'ателье квазар')))).toEqual(
      new Set([ids.linen, ids.bag]),
    );
    // Слово, которого нет ни в названии, ни у поставщика, — ничего (AND по всем словам).
    expect((await search(subscriber, 'квазар велосипед')).items).toEqual([]);
  });

  it('ответы с доступом и без — разные ETag', async () => {
    const url = withQuery('/api/v1/search', { q: 'Квазар' });
    const withAccess = await call(ctx, subscriber.token, 'GET', url);
    const without = await call(ctx, guest.token, 'GET', url);
    expect(withAccess.headers.etag).not.toBe(without.headers.etag);
    // ETag пользователя с доступом не даёт 304 пользователю без доступа.
    const conditional = await call(ctx, guest.token, 'GET', url, {
      headers: { 'if-none-match': String(withAccess.headers.etag) },
    });
    expect(conditional.statusCode).toBe(200);
    expect(productPageSchema.parse(conditional.json()).items).toEqual([]);
  });
});

/** Узлы плана EXPLAIN (FORMAT JSON): тип и таблица. */
function planNodes(plan: unknown): { type: string; relation?: string; index?: string }[] {
  const nodes: { type: string; relation?: string; index?: string }[] = [];
  const visit = (node: Record<string, unknown>) => {
    nodes.push({
      type: String(node['Node Type']),
      ...(typeof node['Relation Name'] === 'string' ? { relation: node['Relation Name'] } : {}),
      ...(typeof node['Index Name'] === 'string' ? { index: node['Index Name'] } : {}),
    });
    for (const child of (node.Plans as Record<string, unknown>[] | undefined) ?? []) visit(child);
  };
  visit(((plan as { Plan: Record<string, unknown> }[])[0] ?? { Plan: {} }).Plan);
  return nodes;
}

describe('фолбэк pg_trgm: план и цена (§6.3: p95 < 20 мс на 50 тыс. строк)', () => {
  it('идёт через GIN-индекс по lower(title), а не Seq Scan по товарам', async () => {
    // На маленькой таблице Seq Scan дешевле по оценке — тем показательнее: план задают
    // настройки фолбэка (enable_seqscan = off), а не размер таблицы. На 50 тыс. товаров
    // планировщик без них выбирал Seq Scan (ревью этапа 1).
    const nodes = await ctx.db.transaction().execute(async (trx) => {
      await applyTrigramSettings(trx);
      const { rows } = await sql<{ 'QUERY PLAN': unknown }>`
        EXPLAIN (FORMAT JSON) ${trigramQuery('плтье', null, 31)}
      `.execute(trx);
      return planNodes(rows[0]?.['QUERY PLAN']);
    });
    expect(nodes).toContainEqual({
      type: 'Bitmap Index Scan',
      index: 'products_title_trgm_idx',
    });
    expect(nodes).not.toContainEqual(
      expect.objectContaining({ type: 'Seq Scan', relation: 'products' }),
    );
  });

  it('настройки фолбэка не утекают в пул: SET LOCAL живёт до конца транзакции', async () => {
    // Одно соединение: фолбэк в транзакции, затем на нём же — обычный запрос.
    const rows = await ctx.db.connection().execute(async (conn) => {
      await conn.transaction().execute(async (trx) => {
        await applyTrigramSettings(trx);
        await trigramQuery('плтье', null, 31).execute(trx);
      });
      const result = await sql<{ seqscan: string; threshold: string }>`
        SELECT current_setting('enable_seqscan') AS seqscan,
               current_setting('pg_trgm.word_similarity_threshold') AS threshold
      `.execute(conn);
      return result.rows;
    });
    expect(rows).toEqual([{ seqscan: 'on', threshold: '0.6' }]);
  });

  it(`ранжируются не больше ${TRIGRAM_CANDIDATES_MAX} совпадений: опечатка в частом слове не обходит весь каталог`, async () => {
    const supplierId = ids.other as string;
    const { id: categoryId } = await ctx.db
      .selectFrom('categories')
      .select('id')
      .where('title', '=', 'Сумки')
      .executeTakeFirstOrThrow();
    await ctx.db
      .insertInto('products')
      .values(
        Array.from({ length: TRIGRAM_CANDIDATES_MAX + 20 }, (_, index) => ({
          title: `Кардиган №${index}`,
          supplier_id: supplierId,
          category_id: categoryId,
          price_rub: 100_000,
          status: 'published',
        })),
      )
      .execute();
    const paged = await collectPages(async (cursor) =>
      search(guest, 'кардган', cursor === null ? {} : { cursor }),
    );
    expect(paged.items.length).toBe(TRIGRAM_CANDIDATES_MAX);
    // Листание по (ранг, id) внутри набора кандидатов без повторов.
    expect(new Set(paged.items.map((item) => item.id)).size).toBe(TRIGRAM_CANDIDATES_MAX);
  });

  it('без параллельного плана: набор кандидатов у страниц один и тот же', async () => {
    // После предыдущего теста в каталоге 520+ «Кардиганов». Дешёвый параллелизм: Gather над
    // Parallel Bitmap Heap Scan отдаёт совпадения вперемешку, и первые TRIGRAM_CANDIDATES_MAX у
    // страниц разные (ревью этапа 1: 7 разных наборов за 7 запросов). Настройки фолбэка его
    // запрещают.
    await sql`ANALYZE products`.execute(ctx.db);
    const plan = async (parallelAllowed: boolean) =>
      ctx.db.transaction().execute(async (trx) => {
        await sql`
          SELECT set_config('parallel_setup_cost', '0', true),
                 set_config('parallel_tuple_cost', '0', true),
                 set_config('min_parallel_table_scan_size', '0', true),
                 set_config('min_parallel_index_scan_size', '0', true)
        `.execute(trx);
        await applyTrigramSettings(trx);
        if (parallelAllowed) {
          await sql`SELECT set_config('max_parallel_workers_per_gather', '2', true)`.execute(trx);
        }
        const { rows } = await sql<{ 'QUERY PLAN': unknown }>`
          EXPLAIN (FORMAT JSON) ${trigramQuery('кардган', null, 31)}
        `.execute(trx);
        return planNodes(rows[0]?.['QUERY PLAN']).map((node) => node.type);
      });
    // Контроль: без запрета план параллельный — тест проверяет именно запрет.
    expect(await plan(true)).toContain('Gather');
    const nodes = await plan(false);
    expect(nodes).not.toContain('Gather');
    expect(nodes).toContain('Bitmap Index Scan');
  });
});
