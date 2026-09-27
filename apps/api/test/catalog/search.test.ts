import { decodeCursor, type ProductPage, productPageSchema } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prefixTsQuery, searchTerms } from '../../src/catalog/search.ts';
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

// Поиск (§6.3, скрин 9319): FTS `ru` с префиксами и морфологией, ранг ts_rank_cd, фолбэк
// pg_trgm при пустой выдаче, имя поставщика — только с доступом, от 2 символов (§19 п. 38).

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

  it('ответы с доступом и без — разные записи кэша и разные ETag', async () => {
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
