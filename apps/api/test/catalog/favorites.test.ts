import {
  bootstrapResponseSchema,
  favoriteCountsSchema,
  meSettingsResponseSchema,
  productPageSchema,
  supplierPageSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../helpers.ts';
import {
  call,
  collectPages,
  grantTrial,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  signIn,
  withQuery,
} from './fixtures.ts';

// Избранное на сервере (§6.2): товары — всем, поставщики — только с доступом; счётчики для
// бейджа (total = товары + поставщики [9321/9322]); «Найти в избранном» и сортировка [9321].
// Плюс PATCH /v1/me/settings (валюта [9296]).

let ctx: TestContext;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  await relaxRateLimits(ctx.db);
  const db = ctx.db;
  const root = await insertCategory(db, 'Женщинам', null);
  const dresses = await insertCategory(db, 'Платья', root);
  ids.supplier = await insertSupplier(db, { name: 'Модный Дом' });
  ids.second = await insertSupplier(db, { name: 'Бутик ЛЕТО' });
  ids.off = await insertSupplier(db, { name: 'Выключенный', isActive: false });
  const product = (title: string, price: number, publishedAt: string) =>
    insertProduct(db, {
      title,
      supplierId: ids.supplier as string,
      categoryId: dresses,
      price,
      publishedAt,
    });
  ids.red = await product('Платье красное', 300_000, '2026-09-01T00:00:00Z');
  ids.blue = await product('Платье синее', 100_000, '2026-09-02T00:00:00Z');
  ids.skirt = await product('Юбка-карандаш', 200_000, '2026-09-03T00:00:00Z');
  ids.draft = await insertProduct(db, {
    title: 'Черновик',
    supplierId: ids.supplier,
    categoryId: dresses,
    price: 1,
    status: 'draft',
  });
});

afterAll(async () => {
  await ctx?.close();
});

describe('избранные товары', () => {
  it('PUT/DELETE идемпотентны и возвращают счётчики; невидимый товар — 404', async () => {
    const user = await signIn(ctx);
    const put = (id: string) => call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${id}`);
    const first = await put(ids.red as string);
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(favoriteCountsSchema.parse(first.json())).toEqual({
      products: 1,
      suppliers: 0,
      total: 1,
    });
    expect(favoriteCountsSchema.parse((await put(ids.red as string)).json()).products).toBe(1);
    expect(favoriteCountsSchema.parse((await put(ids.blue as string)).json()).total).toBe(2);

    expect((await put(ids.draft as string)).statusCode).toBe(404);
    expect((await put(crypto.randomUUID())).statusCode).toBe(404);

    const remove = (id: string) =>
      call(ctx, user.token, 'DELETE', `/api/v1/favorites/products/${id}`);
    expect(favoriteCountsSchema.parse((await remove(ids.red as string)).json()).total).toBe(1);
    expect(favoriteCountsSchema.parse((await remove(ids.red as string)).json()).total).toBe(1);
    expect((await remove(crypto.randomUUID())).statusCode).toBe(200);
  });

  it('список: сортировки, поиск по подстроке и словам, keyset; снятый с публикации — скрыт', async () => {
    const user = await signIn(ctx);
    // Порядок добавления — не порядок публикации (красное, синее, юбка): синее, юбка, красное.
    const added: Array<[string | undefined, string]> = [
      [ids.blue, '2020-01-10T00:00:00Z'],
      [ids.skirt, '2020-01-11T00:00:00Z'],
      [ids.red, '2020-01-12T00:00:00Z'],
    ];
    for (const [id, at] of added) {
      await call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${id}`);
      await ctx.db
        .updateTable('favorite_products')
        .set({ created_at: new Date(at) })
        .where('user_id', '=', user.userId)
        .where('target_id', '=', id as string)
        .execute();
    }
    const list = async (query: Record<string, string | number> = {}) => {
      const response = await call(
        ctx,
        user.token,
        'GET',
        withQuery('/api/v1/favorites/products', query),
      );
      expect(response.statusCode, response.body).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
      return productPageSchema.parse(response.json());
    };
    const titles = (page: { items: { title: string }[] }) => page.items.map((item) => item.title);

    // «Новинки» — последние добавленные в избранное сначала (§19 п. 47), а не по публикации.
    expect(titles(await list())).toEqual(['Платье красное', 'Юбка-карандаш', 'Платье синее']);
    expect(titles(await list({ sort: 'price_asc' }))).toEqual([
      'Платье синее',
      'Юбка-карандаш',
      'Платье красное',
    ]);
    // Подстрока без учёта регистра и слова с морфологией.
    expect(titles(await list({ q: 'КРАС' }))).toEqual(['Платье красное']);
    expect(titles(await list({ q: 'платья' }))).toEqual(['Платье красное', 'Платье синее']);
    expect(titles(await list({ q: 'арандаш' }))).toEqual(['Юбка-карандаш']);
    // Пустой q — как без поиска.
    expect(titles(await list({ q: '' }))).toHaveLength(3);

    const paged = await collectPages((cursor) =>
      list(cursor === null ? { limit: 1 } : { limit: 1, cursor }),
    );
    expect(titles({ items: paged.items })).toEqual([
      'Платье красное',
      'Юбка-карандаш',
      'Платье синее',
    ]);
    const cheaper = await collectPages((cursor) =>
      list(
        cursor === null ? { sort: 'price_asc', limit: 1 } : { sort: 'price_asc', limit: 1, cursor },
      ),
    );
    expect(titles({ items: cheaper.items })).toEqual([
      'Платье синее',
      'Юбка-карандаш',
      'Платье красное',
    ]);
    // Курсор «Новинок» — время добавления, у «Дешевле» — цена: чужой курсор — 400.
    const newest = (await list({ limit: 1 })).next_cursor;
    const cheapest = (await list({ sort: 'price_asc', limit: 1 })).next_cursor;
    expect(newest).not.toBeNull();
    expect(cheapest).not.toBeNull();
    for (const [sort, cursor] of [
      ['price_asc', newest],
      ['new', cheapest],
    ] as const) {
      const response = await call(
        ctx,
        user.token,
        'GET',
        withQuery('/api/v1/favorites/products', { sort, limit: 1, cursor: cursor ?? '' }),
      );
      expect(response.statusCode, `${sort} с чужим курсором`).toBe(400);
    }

    // Убрали и вернули — снова первым в «Новинках».
    await call(ctx, user.token, 'DELETE', `/api/v1/favorites/products/${ids.blue}`);
    await call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${ids.blue}`);
    expect(titles(await list())).toEqual(['Платье синее', 'Платье красное', 'Юбка-карандаш']);

    await ctx.db
      .updateTable('products')
      .set({ status: 'archived' })
      .where('id', '=', ids.skirt as string)
      .execute();
    try {
      expect(titles(await list())).toEqual(['Платье синее', 'Платье красное']);
    } finally {
      await ctx.db
        .updateTable('products')
        .set({ status: 'published' })
        .where('id', '=', ids.skirt as string)
        .execute();
    }
  });
});

describe('избранные поставщики — только с доступом', () => {
  it('без доступа: 402 на все операции, строки не пишутся', async () => {
    const guest = await signIn(ctx);
    for (const [method, url] of [
      ['GET', '/api/v1/favorites/suppliers'],
      ['PUT', `/api/v1/favorites/suppliers/${ids.supplier}`],
      ['DELETE', `/api/v1/favorites/suppliers/${ids.supplier}`],
    ] as const) {
      const response = await call(ctx, guest.token, method, url);
      expect(response.statusCode, `${method} ${url}`).toBe(402);
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    const rows = await ctx.db
      .selectFrom('favorite_suppliers')
      .selectAll()
      .where('user_id', '=', guest.userId)
      .execute();
    expect(rows).toEqual([]);
  });

  it('с доступом: добавление, счётчики с поставщиками, поиск по имени, порядок добавления', async () => {
    const user = await signIn(ctx, { access: true });
    await call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${ids.red}`);
    const put = (id: string) => call(ctx, user.token, 'PUT', `/api/v1/favorites/suppliers/${id}`);
    expect(favoriteCountsSchema.parse((await put(ids.supplier as string)).json())).toEqual({
      products: 1,
      suppliers: 1,
      total: 2,
    });
    expect(favoriteCountsSchema.parse((await put(ids.second as string)).json()).total).toBe(3);
    expect((await put(ids.off as string)).statusCode).toBe(404);

    const list = async (query: Record<string, string | number> = {}) => {
      const response = await call(
        ctx,
        user.token,
        'GET',
        withQuery('/api/v1/favorites/suppliers', query),
      );
      expect(response.statusCode, response.body).toBe(200);
      return supplierPageSchema.parse(response.json());
    };
    const names = (page: { items: { name: string }[] }) => page.items.map((item) => item.name);
    expect(names(await list())).toEqual(['Бутик ЛЕТО', 'Модный Дом']);
    expect(names(await list({ q: 'лето' }))).toEqual(['Бутик ЛЕТО']);
    const paged = await collectPages((cursor) =>
      list(cursor === null ? { limit: 1 } : { limit: 1, cursor }),
    );
    expect(names({ items: paged.items })).toEqual(['Бутик ЛЕТО', 'Модный Дом']);

    const removed = await call(
      ctx,
      user.token,
      'DELETE',
      `/api/v1/favorites/suppliers/${ids.second}`,
    );
    expect(favoriteCountsSchema.parse(removed.json())).toEqual({
      products: 1,
      suppliers: 1,
      total: 2,
    });

    // Счётчики в PUT/DELETE товаров тоже учитывают поставщиков, пока есть доступ.
    const blue = await call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${ids.blue}`);
    expect(favoriteCountsSchema.parse(blue.json())).toEqual({
      products: 2,
      suppliers: 1,
      total: 3,
    });
  });

  it('доступ кончился: поставщики не считаются в бейдже', async () => {
    const user = await signIn(ctx);
    await grantTrial(ctx.db, user.userId);
    await call(ctx, user.token, 'PUT', `/api/v1/favorites/suppliers/${ids.supplier}`);
    await ctx.db
      .updateTable('users')
      .set({ trial_ends_at: new Date(Date.now() - 1000) })
      .where('id', '=', user.userId)
      .execute();
    const response = await call(ctx, user.token, 'PUT', `/api/v1/favorites/products/${ids.red}`);
    expect(favoriteCountsSchema.parse(response.json())).toEqual({
      products: 1,
      suppliers: 0,
      total: 1,
    });
  });
});

describe('PATCH /v1/me/settings', () => {
  it('валюта сохраняется в users.currency и приходит в bootstrap', async () => {
    const user = await signIn(ctx);
    const response = await call(ctx, user.token, 'PATCH', '/api/v1/me/settings', {
      body: { currency: 'KZT' },
    });
    expect(response.statusCode).toBe(200);
    expect(meSettingsResponseSchema.parse(response.json())).toEqual({ currency: 'KZT' });
    const bootstrap = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { authorization: tmaAuthorization(user.initData) },
    });
    expect(bootstrapResponseSchema.parse(bootstrap.json()).user.currency).toBe('KZT');

    const invalid = await call(ctx, user.token, 'PATCH', '/api/v1/me/settings', {
      body: { currency: 'USD' },
    });
    expect(invalid.statusCode).toBe(400);
  });
});
