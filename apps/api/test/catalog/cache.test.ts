import { randomUUID } from 'node:crypto';
import {
  bootstrapResponseSchema,
  encodeCursor,
  productDetailSchema,
  productPageSchema,
  tilesResponseSchema,
  tmaAuthorization,
  topSuppliersResponseSchema,
} from '@tema/contracts';
import { createImgproxySigner } from '@tema/storage';
import { Redis } from 'iovalkey';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadCatalogSnapshot } from '../../src/catalog/snapshot.ts';
import { closeValkey } from '../../src/valkey.ts';
import {
  createLogCapture,
  createTestContext,
  createTestValkey,
  TEST_IMGPROXY,
  TEST_VALKEY_URL,
  type TestContext,
  type TestValkey,
} from '../helpers.ts';
import {
  call,
  catalogVersion,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
  withQuery,
} from './fixtures.ts';

// Кэш ответов каталога в Valkey с ключом-версией (§6.4) и HTTP-кэш (ETag, 304; §5.3).
// Версию поднимает триггер БД при COMMIT любой правки каталога: чтобы убедиться, что ответ
// пришёл из кэша, правим строку в обход триггера и смотрим, что ответ не изменился.

let ctx: TestContext;
let raw: Redis;
let user: SignedIn;
let subscriber: SignedIn;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  raw = new Redis(TEST_VALKEY_URL, { connectionName: 'tema-api-test-cache' });
  await relaxRateLimits(ctx.db);
  ids.root = await insertCategory(ctx.db, 'Женщинам', null);
  ids.sub = await insertCategory(ctx.db, 'Платья', ids.root);
  ids.supplier = await insertSupplier(ctx.db, { name: 'Модный Дом' });
  ids.product = await insertProduct(ctx.db, {
    title: 'Платье',
    supplierId: ids.supplier,
    categoryId: ids.sub,
    price: 100_000,
  });
  await ctx.db
    .insertInto('tiles')
    .values({ title: 'Женщинам', target_type: 'category', target_id: ids.root })
    .execute();
  user = await signIn(ctx);
  subscriber = await signIn(ctx, { access: true });
});

afterAll(async () => {
  if (raw !== undefined) await closeValkey(raw);
  await ctx?.close();
});

/** Правка в обход триггера версии: данные в БД меняются, версия — нет. */
/**
 * Правка без подъёма версии: отключает все триггеры `<table>_bump_catalog_version*` таблицы
 * (у suppliers, categories и tiles UPDATE — отдельный триггер `…_update`, миграция 20260927100300).
 */
async function withoutVersionBump(table: string, change: () => Promise<unknown>) {
  const { rows } = await sql<{ tgname: string }>`
    SELECT tgname FROM pg_trigger
    WHERE tgrelid = ${table}::regclass AND tgname LIKE ${`${table}_bump_catalog_version%`}
  `.execute(ctx.db);
  expect(rows.length).toBeGreaterThan(0);
  const toggle = async (action: 'ENABLE' | 'DISABLE') => {
    for (const { tgname } of rows) {
      await sql`ALTER TABLE ${sql.table(table)} ${sql.raw(action)} TRIGGER ${sql.id(tgname)}`.execute(
        ctx.db,
      );
    }
  };
  await toggle('DISABLE');
  try {
    await change();
  } finally {
    await toggle('ENABLE');
  }
}

async function bumpVersion() {
  await sql`UPDATE app_settings SET catalog_version = catalog_version + 1`.execute(ctx.db);
}

async function cacheKeys(pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, batch] = await raw.scan(
      cursor,
      'MATCH',
      `${ctx.valkey.prefix}${pattern}`,
      'COUNT',
      1000,
    );
    keys.push(...batch);
    cursor = next;
  } while (cursor !== '0');
  return keys;
}

const getProduct = async () => {
  const response = await call(ctx, user.token, 'GET', `/api/v1/products/${ids.product}`);
  expect(response.statusCode).toBe(200);
  return productDetailSchema.parse(response.json());
};

describe('кэш Valkey с ключом-версией', () => {
  it('ответ берётся из кэша, пока версия каталога та же; новая версия — свежие данные', async () => {
    expect((await getProduct()).title).toBe('Платье');
    const version = await catalogVersion(ctx.db);
    expect(await cacheKeys(`catalog:product.*:v${version}:*`)).toHaveLength(1);

    await withoutVersionBump('products', () =>
      ctx.db.updateTable('products').set({ title: 'Платье (правка)' }).execute(),
    );
    expect((await getProduct()).title).toBe('Платье');

    await bumpVersion();
    expect((await getProduct()).title).toBe('Платье (правка)');
  });

  it('обычная правка каталога сама поднимает версию: устаревший ответ не отдаётся', async () => {
    await getProduct();
    await ctx.db.updateTable('products').set({ price_rub: 120_000 }).execute();
    expect((await getProduct()).price).toBe(120_000);
  });

  it('битая или чужая запись в кэше не отдаётся — перечитывается из БД и перезаписывается', async () => {
    await getProduct();
    const version = await catalogVersion(ctx.db);
    const [key] = await cacheKeys(`catalog:product.*:v${version}:*`);
    expect(key).toBeDefined();
    await raw.set(key as string, '{"id":"не товар"}');
    expect((await getProduct()).id).toBe(ids.product);
    await raw.set(key as string, 'не json');
    expect((await getProduct()).id).toBe(ids.product);
    expect(
      productDetailSchema.safeParse(JSON.parse((await raw.get(key as string)) ?? '')).success,
    ).toBe(true);
  });

  it('параллельные промахи по одному ключу дают один и тот же ответ', async () => {
    await bumpVersion();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        call(ctx, user.token, 'GET', `/api/v1/categories/${ids.sub}/products`),
      ),
    );
    const bodies = new Set(responses.map((response) => response.body));
    expect(responses.every((response) => response.statusCode === 200)).toBe(true);
    expect(bodies.size).toBe(1);
  });

  it('плитки и дерево в bootstrap — из того же кэша', async () => {
    const bootstrap = async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/bootstrap',
        headers: { authorization: tmaAuthorization(user.initData) },
      });
      return bootstrapResponseSchema.parse(response.json());
    };
    const before = await bootstrap();
    expect(before.catalog.categories[0]?.title).toBe('Женщинам');

    await withoutVersionBump('categories', () =>
      ctx.db
        .updateTable('categories')
        .set({ title: 'Женщинам!' })
        .where('id', '=', ids.root as string)
        .execute(),
    );
    expect((await bootstrap()).catalog.categories[0]?.title).toBe('Женщинам');

    await bumpVersion();
    const after = await bootstrap();
    expect(after.catalog.categories[0]?.title).toBe('Женщинам!');
    expect(after.catalog.version).toBe(await catalogVersion(ctx.db));

    const tiles = tilesResponseSchema.parse(
      (await call(ctx, user.token, 'GET', '/api/v1/tiles')).json(),
    );
    expect(tiles).toEqual({ version: after.catalog.version, tiles: after.catalog.tiles });
  });
});

describe('HTTP-кэш: ETag по версии, 304', () => {
  const url = () => `/api/v1/categories/${ids.sub}/products`;

  it('общий ответ: private, no-cache + ETag; тот же ETag → 304 без тела', async () => {
    const first = await call(ctx, user.token, 'GET', url());
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^W\/".+"$/);

    const again = await call(ctx, user.token, 'GET', url(), { headers: { 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');
    expect(again.headers.etag).toBe(etag);

    // Список ETag и `*` по RFC 9110.
    const list = await call(ctx, user.token, 'GET', url(), {
      headers: { 'if-none-match': `W/"other", ${etag}` },
    });
    expect(list.statusCode).toBe(304);
  });

  it('после правки каталога ETag другой — 200 с новыми данными', async () => {
    const first = await call(ctx, user.token, 'GET', url());
    const etag = String(first.headers.etag);
    await insertProduct(ctx.db, {
      title: 'Новинка',
      supplierId: ids.supplier as string,
      categoryId: ids.sub as string,
      price: 5_000,
    });
    const next = await call(ctx, user.token, 'GET', url(), { headers: { 'if-none-match': etag } });
    expect(next.statusCode).toBe(200);
    expect(next.headers.etag).not.toBe(etag);
    expect(productPageSchema.parse(next.json()).items[0]?.title).toBe('Новинка');
  });

  it('список «Горячие предложения» [9455] — тот же HTTP-кэш: ETag по версии, 304', async () => {
    const hotList = '/api/v1/hot/list?sort=price_asc';
    const first = await call(ctx, user.token, 'GET', hotList);
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^W\/".+"$/);
    const again = await call(ctx, user.token, 'GET', hotList, {
      headers: { 'if-none-match': etag },
    });
    expect(again.statusCode).toBe(304);
  });

  it('пользовательские ответы — private, no-store, без ETag', async () => {
    const response = await call(ctx, user.token, 'GET', '/api/v1/favorites/products');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers.etag).toBeUndefined();
  });
});

describe('ключи кэша — только из каталога, не из ввода клиента (ревью безопасности этапа 1)', () => {
  const ok = async (url: string, who: SignedIn = user) => {
    const response = await call(ctx, who.token, 'GET', url);
    expect(response.statusCode, `${url}: ${response.body}`).toBe(200);
    return response;
  };

  it('первая страница кэшируется; поддельный курсор и другой limit — из БД, без записей', async () => {
    const version = await catalogVersion(ctx.db);
    const products = `/api/v1/categories/${ids.sub}/products`;
    await ok(products);
    await ok('/api/v1/promo/products');
    await ok('/api/v1/hot/products');
    await ok('/api/v1/hot/list');
    const before = (await cacheKeys(`catalog:*:v${version}:*`)).length;

    for (let index = 0; index < 5; index++) {
      const newCursor = encodeCursor([
        'new',
        `2026-0${index + 1}-01T00:00:00.000000Z`,
        randomUUID(),
      ]);
      const priceCursor = encodeCursor(['price_asc', 1_000 + index, randomUUID()]);
      await ok(withQuery(products, { cursor: newCursor }));
      await ok(withQuery(products, { sort: 'price_asc', cursor: priceCursor }));
      await ok(withQuery('/api/v1/promo/products', { cursor: newCursor }));
      await ok(withQuery('/api/v1/hot/products', { cursor: newCursor }));
      await ok(withQuery('/api/v1/hot/list', { cursor: newCursor }));
      await ok(withQuery('/api/v1/hot/list', { sort: 'price_asc', cursor: priceCursor }));
      await ok(withQuery(products, { limit: index + 1 }));
    }
    expect(await catalogVersion(ctx.db)).toBe(version);
    expect(await cacheKeys(`catalog:*:v${version}:*`)).toHaveLength(before);
  });

  it('поиск в Valkey не кэшируется: строка запроса произвольная', async () => {
    for (const q of ['платье', 'плтье', `случайно ${randomUUID()}`]) {
      await ok(withQuery('/api/v1/search', { q }));
    }
    expect(await cacheKeys('catalog:search.*')).toEqual([]);
  });

  it('«не найдено» не сохраняется: случайный uuid не заводит запись', async () => {
    const version = await catalogVersion(ctx.db);
    const before = (await cacheKeys(`catalog:*:v${version}:*`)).length;
    for (const url of [
      `/api/v1/products/${randomUUID()}`,
      `/api/v1/categories/${randomUUID()}`,
      `/api/v1/categories/${randomUUID()}/products`,
      `/api/v1/suppliers/${randomUUID()}`,
      `/api/v1/suppliers/${randomUUID()}/products`,
    ]) {
      const response = await call(ctx, subscriber.token, 'GET', url);
      expect(response.statusCode, url).toBe(404);
    }
    expect(await cacheKeys(`catalog:*:v${version}:*`)).toHaveLength(before);
  });

  it('поставщики: кэш — без фильтра и с одной категорией; пустая страница и сочетания — мимо', async () => {
    const version = await catalogVersion(ctx.db);
    await ok('/api/v1/suppliers', subscriber);
    const before = await cacheKeys(`catalog:suppliers.*:v${version}:*`);
    expect(before).toHaveLength(1);
    await ok(withQuery('/api/v1/suppliers', { categories: randomUUID() }), subscriber);
    await ok(
      withQuery('/api/v1/suppliers', { categories: `${ids.root},${randomUUID()}` }),
      subscriber,
    );
    expect(await cacheKeys(`catalog:suppliers.*:v${version}:*`)).toHaveLength(1);
  });

  it('ТОП поставщиков [9453]: ввода клиента нет — одна запись на версию, и у пустого блока', async () => {
    const top = async () =>
      topSuppliersResponseSchema.parse((await ok('/api/v1/suppliers/top', subscriber)).json());
    const version = await catalogVersion(ctx.db);
    expect(await top()).toEqual({ items: [] });
    expect(await top()).toEqual({ items: [] });
    expect(await cacheKeys(`catalog:top-suppliers.*:v${version}:*`)).toHaveLength(1);

    // Ответ из кэша, пока версия та же; новая версия — флаг виден.
    await withoutVersionBump('suppliers', () =>
      ctx.db
        .updateTable('suppliers')
        .set({ is_top: true })
        .where('id', '=', ids.supplier as string)
        .execute(),
    );
    expect(await top()).toEqual({ items: [] });
    await bumpVersion();
    expect((await top()).items.map((item) => item.id)).toEqual([ids.supplier]);
  });
});

describe('снимок каталога', () => {
  it('версия в теле — та, что передал вызывающий код (ключ кэша и ETag), а не своё чтение', async () => {
    const imgproxy = createImgproxySigner(TEST_IMGPROXY);
    const version = await catalogVersion(ctx.db);
    const snapshot = await loadCatalogSnapshot(ctx.db, imgproxy, version - 1);
    expect(snapshot.version).toBe(version - 1);
    expect(snapshot.tiles.length).toBeGreaterThan(0);
  });
});

describe('отдельный Valkey для кэша (AppDeps.cacheValkey)', () => {
  let split: TestContext;
  let cacheStore: TestValkey;

  beforeAll(async () => {
    cacheStore = createTestValkey(createLogCapture().logger);
    split = await createTestContext({ deps: { cacheValkey: cacheStore.client } });
  });
  afterAll(async () => {
    await split?.close();
    await cacheStore?.cleanup();
  });

  async function keys(prefix: string, pattern: string): Promise<string[]> {
    const found: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await raw.scan(cursor, 'MATCH', `${prefix}${pattern}`, 'COUNT', 1000);
      found.push(...batch);
      cursor = next;
    } while (cursor !== '0');
    return found;
  }

  it('кэш каталога — в своём Valkey, сессии и лимиты — в основном', async () => {
    const who = await signIn(split);
    const response = await call(split, who.token, 'GET', '/api/v1/tiles');
    expect(response.statusCode).toBe(200);
    expect(await keys(cacheStore.prefix, 'catalog:*')).not.toEqual([]);
    expect(await keys(split.valkey.prefix, 'catalog:*')).toEqual([]);
    expect(await keys(split.valkey.prefix, 'session:*')).not.toEqual([]);
    expect(await keys(split.valkey.prefix, 'ratelimit:*')).not.toEqual([]);
    expect(await keys(cacheStore.prefix, 'session:*')).toEqual([]);
  });
});
