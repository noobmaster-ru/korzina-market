import { randomUUID } from 'node:crypto';
import { basketResultSchema, basketStartSchema } from '@tema/contracts';
import { RANKING_VERSION } from '@tema/domain';
import { MarketplaceError, productLink, type SourceProduct } from '@tema/marketplaces';
import { BasketError, extractBasket } from '@tema/marketplaces/basket';
import {
  BASKET_QUEUE,
  BASKET_TASK_MS,
  type BasketJob,
  type BasketStore,
  basketKey,
  createBasketStore,
} from '@tema/marketplaces/basket-service';
import { storeKey } from '@tema/marketplaces/service';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext, type TestContext } from '../helpers.ts';
import {
  call,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
} from './fixtures.ts';

let ctx: TestContext, store: BasketStore, boss: PgBoss, guest: SignedIn, other: SignedIn;
let productId: string, draftId: string;
let now = Date.now();
const jobs: BasketJob[] = [];
const config = { enabled: true, sources: ['wildberries'] as const };
const url = (id: string) => `https://www.wildberries.ru/basket?shareId=${id}`;
const basket = extractBasket(
  JSON.stringify({
    items: [
      { nmId: 1, chrtId: 10, quantity: 2 },
      { nmId: 1, chrtId: 10, quantity: 3 },
      { nmId: 2, chrtId: 20, quantity: 1 },
    ],
  }),
);
const loadBasket = vi.fn(async () => basket);
const loadProduct = vi.fn(async (raw: string): Promise<SourceProduct> => {
  const link = productLink(new URL(raw));
  if (link.product_id === '2') throw new MarketplaceError('title_not_found');
  return {
    ...link,
    title: 'Джемпер трикотажный',
    attributes: {},
    extraction_method: 'wb-cdn',
    parser_version: '1',
    fetched_at: new Date().toISOString(),
  };
});
const version = async () =>
  (await ctx.db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
    .catalog_version;
function setup(overrides: Partial<Parameters<typeof createBasketStore>[0]> = {}) {
  return createBasketStore({
    redis: ctx.valkey.client,
    enabled: true,
    config,
    rankingVersion: RANKING_VERSION,
    catalogVersion: version,
    now: () => now,
    resolveBasket: loadBasket,
    resolve: loadProduct,
    rank: async () => [
      { id: productId, score: 10 },
      { id: draftId, score: 9 },
    ],
    enqueue: async (job) => {
      jobs.push(job);
      return boss.send(BASKET_QUEUE, job);
    },
    ...overrides,
  });
}
beforeAll(async () => {
  const delegate: BasketStore = {
    start: (...args) => store.start(...args),
    read: (...args) => store.read(...args),
    run: (...args) => store.run(...args),
  };
  ctx = await createTestContext({ deps: { basket: delegate } });
  await relaxRateLimits(ctx.db);
  const root = await insertCategory(ctx.db, 'Женщинам', null);
  const category = await insertCategory(ctx.db, 'Джемперы', root);
  const supplier = await insertSupplier(ctx.db, {
    name: 'Секрет корзины',
    description: 'private-description',
  });
  productId = await insertProduct(ctx.db, {
    title: 'Джемпер',
    categoryId: category,
    supplierId: supplier,
    price: 50000,
  });
  draftId = await insertProduct(ctx.db, {
    title: 'Черновик',
    categoryId: category,
    supplierId: supplier,
    price: 100,
    status: 'draft',
  });
  guest = await signIn(ctx);
  other = await signIn(ctx);
  boss = new PgBoss({
    connectionString: ctx.testDb.connectionString,
    schema: 'basket_test',
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => {});
  await boss.start();
  await boss.createQueue(BASKET_QUEUE, { retryLimit: 0, expireInSeconds: BASKET_TASK_MS / 1000 });
  store = setup();
});
beforeEach(async () => {
  // Собственный префикс теста, не FLUSHDB: соседние suites/локальные сессии не затрагиваются.
  let cursor = '0';
  do {
    const [next, keys] = await ctx.valkey.client.scan(
      cursor,
      'MATCH',
      `${ctx.valkey.prefix}marketplace:*`,
      'COUNT',
      100,
    );
    if (keys.length)
      await ctx.valkey.client.del(...keys.map((key) => key.slice(ctx.valkey.prefix.length)));
    cursor = next;
  } while (cursor !== '0');
  jobs.length = 0;
  loadBasket.mockClear();
  loadBasket.mockImplementation(async () => basket);
  loadProduct.mockClear();
  now = Date.now();
  store = setup();
});
afterAll(async () => {
  await boss?.stop({ graceful: false });
  await ctx?.close();
});
async function start(id: string = randomUUID(), user = guest) {
  const response = await call(ctx, user.token, 'POST', '/api/v1/search/by-basket', {
    body: { url: url(id) },
  });
  expect(response.statusCode, response.body).toBe(202);
  return basketStartSchema.parse(response.json());
}
const runLast = async (signal = AbortSignal.timeout(5000)) => {
  const job = jobs.at(-1);
  if (!job) throw new Error('job');
  await store.run(job, signal);
  return job.id;
};
describe('корзина: API, worker, PostgreSQL и Valkey', () => {
  it('два worker и повтор одной задачи загружают по одной корзине; состав занимает общий WB slot', async () => {
    let active = 0,
      peak = 0;
    loadBasket.mockImplementation(async () => {
      expect(await ctx.valkey.client.get(storeKey('domain:wildberries'))).toBeTruthy();
      expect(await ctx.valkey.client.zcard(storeKey('downloads'))).toBe(1);
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 30));
      active--;
      return basket;
    });
    await store.start(guest.userId, url('worker-one'));
    await store.start(other.userId, url('worker-two'));
    const one = jobs[0],
      two = jobs[1];
    if (!one || !two) throw new Error('jobs');
    await Promise.all([
      store.run(one, AbortSignal.timeout(5000)),
      setup().run(two, AbortSignal.timeout(5000)),
      setup().run(one, AbortSignal.timeout(5000)),
    ]);
    expect(loadBasket).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
    expect((await store.read(guest.userId, one.id)).status).toBe('ready');
    expect((await store.read(other.userId, two.id)).status).toBe('ready');
    expect(await ctx.valkey.client.get(basketKey('worker'))).toBeNull();
  });
  it('два API дедуплицируют только в пределах владельца; очередь не содержит URL/состав', async () => {
    const ids = await Promise.all([
      store.start(guest.userId, url('shared-fixture')),
      setup().start(guest.userId, url('shared-fixture')),
    ]);
    expect(ids[0]?.id).toBe(ids[1]?.id);
    expect(jobs).toHaveLength(1);
    expect(Object.keys(jobs[0] ?? {}).sort()).toEqual(['deadline', 'id', 'token']);
    expect(JSON.stringify(jobs)).not.toContain('shared-fixture');
    const foreign = await call(ctx, other.token, 'GET', `/api/v1/search/by-basket/${ids[0]?.id}`);
    expect(foreign.statusCode).toBe(404);
    const otherBasket = await store.start(other.userId, url('shared-fixture'));
    expect(otherBasket.id).not.toBe(ids[0]?.id);
    expect(jobs).toHaveLength(2);
  });
  it('сохраняет количества/повторы, частичную ошибку и текущие безопасные DTO', async () => {
    await start('dto-fixture');
    const id = await runLast();
    const response = await call(ctx, guest.token, 'GET', `/api/v1/search/by-basket/${id}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const body = basketResultSchema.parse(response.json());
    if (body.status !== 'ready') throw new Error('ready');
    expect(body.items.map((row) => row.quantity)).toEqual([2, 3, 1]);
    expect(body.items.map((row) => row.selected)).toEqual([productId, productId, null]);
    expect(body.items[0]?.candidates.map((card) => card.id)).toEqual([productId]);
    expect(body.items[0]?.candidates[0]?.price).toBe(50000);
    expect(body.items[2]?.code).toBe('title_not_found');
    expect(loadProduct).toHaveBeenCalledTimes(2);
    for (const secret of [
      'dto-fixture',
      'shareId',
      'Секрет корзины',
      'private-description',
      draftId,
    ]) {
      expect(response.body).not.toContain(secret);
      expect(ctx.logs.text()).not.toContain(secret);
    }
    expect(await ctx.valkey.client.ttl(basketKey(`session:${id}`))).toBeGreaterThan(800);
    expect(await ctx.valkey.client.zcard(basketKey('pending'))).toBe(0);
    expect(await ctx.valkey.client.zcard(basketKey(`active:${guest.userId}`))).toBe(0);
  });
  it('настоящий pg-boss выполняет обработчик; повтор/stale token не перезаписывает результат', async () => {
    await start('queue-fixture');
    await boss.work<BasketJob>(BASKET_QUEUE, { pollingIntervalSeconds: 0.5 }, async (records) => {
      for (const record of records) await store.run(record.data, record.signal);
    });
    const job = jobs.at(-1);
    if (!job) throw new Error('job');
    await vi.waitFor(
      async () => expect((await store.read(guest.userId, job.id)).status).toBe('ready'),
      { timeout: 5000 },
    );
    await boss.offWork(BASKET_QUEUE);
    await store.run(job, AbortSignal.timeout(1000));
    await store.run({ ...job, token: randomUUID() }, AbortSignal.timeout(1000));
    expect(loadBasket).toHaveBeenCalledTimes(1);
  });
  it('после изменения каталога отдаёт 409; повтор использует публичные карточки и новые цены', async () => {
    await start('version-fixture');
    const id = await runLast();
    await ctx.db
      .updateTable('products')
      .set({ price_rub: 12345 })
      .where('id', '=', productId)
      .execute();
    expect((await call(ctx, guest.token, 'GET', `/api/v1/search/by-basket/${id}`)).statusCode).toBe(
      409,
    );
    const fresh = await store.start(guest.userId, url('version-fixture'));
    expect(fresh.id).not.toBe(id);
    await runLast();
    const response = await call(ctx, guest.token, 'GET', `/api/v1/search/by-basket/${fresh.id}`);
    expect(response.json().items[0].candidates[0].price).toBe(12345);
    expect(loadProduct).toHaveBeenCalledTimes(2);
    await ctx.db
      .updateTable('products')
      .set({ status: 'draft' })
      .where('id', '=', productId)
      .execute();
    const hidden = await store.start(guest.userId, url('version-fixture'));
    await runLast();
    const hiddenBody = (
      await call(ctx, guest.token, 'GET', `/api/v1/search/by-basket/${hidden.id}`)
    ).json();
    expect(hiddenBody.items[0].candidates).toEqual([]);
    expect(hiddenBody.items[0].selected).toBeNull();
    await ctx.db
      .updateTable('products')
      .set({ status: 'published', price_rub: 50000 })
      .where('id', '=', productId)
      .execute();
  });
  it('падение worker/deadline оставляет готовую часть; устаревший worker не пишет поверх', async () => {
    await start('deadline-fixture');
    const job = jobs[0];
    if (!job) throw new Error('job');
    const key = basketKey(`session:${job.id}`);
    const saved = JSON.parse((await ctx.valkey.client.get(key)) ?? '{}');
    await ctx.valkey.client.set(
      key,
      JSON.stringify({
        ...saved,
        basket,
        total: 3,
        phase: 'matching',
        version: await version(),
        ranking_version: RANKING_VERSION,
        items: [{ ...basket.items[0], ranked: [{ id: productId, score: 10 }], selected: null }],
        completed: 1,
      }),
      'KEEPTTL',
    );
    now += BASKET_TASK_MS + 1;
    const result = await store.read(guest.userId, job.id);
    expect(result.status).toBe('ready');
    expect(result.items?.map((row) => row.selected)).toEqual([productId, productId, null]);
    expect(result.items?.map((row) => row.quantity)).toEqual([2, 3, 1]);
    expect(result.items?.[2]?.code).toBe('source_unavailable');
    await store.run(job, AbortSignal.timeout(1000));
    expect(loadBasket).not.toHaveBeenCalled();
  });
  it('отмена зависшего источника освобождает slots; ошибка/пустая корзина видны явно', async () => {
    loadBasket.mockImplementationOnce(() => new Promise(() => {}));
    await start('abort-fixture');
    const cancelled = await runLast(AbortSignal.timeout(40));
    expect((await store.read(guest.userId, cancelled)).code).toBe('source_unavailable');
    expect(await ctx.valkey.client.zcard(storeKey('downloads'))).toBe(0);
    expect(await ctx.valkey.client.get(basketKey('worker'))).toBeNull();
    loadBasket.mockRejectedValueOnce(new BasketError('basket_not_found'));
    await start('gone-fixture');
    const gone = await runLast();
    expect((await store.read(guest.userId, gone)).code).toBe('basket_not_found');
    loadBasket.mockResolvedValueOnce(extractBasket('{"items":[]}'));
    await start('empty-fixture');
    const empty = await runLast();
    expect((await store.read(guest.userId, empty)).items).toEqual([]);
  });
  it('свои атомарные лимиты 1 активная / 3 в минуту / очередь 20', async () => {
    const local = setup({ enqueue: async () => true });
    await local.start('active', url('active-1'));
    await expect(local.start('active', url('active-2'))).rejects.toMatchObject({ code: 'busy' });
    for (let i = 0; i < 3; i++) {
      await local.start('rate', url(`rate-${i}`));
      await ctx.valkey.client.del(basketKey('active:rate'));
    }
    await expect(local.start('rate', url('rate-3'))).rejects.toMatchObject({
      code: 'rate_limited',
    });
    for (let i = 0; i < 20; i++)
      await ctx.valkey.client.zadd(basketKey('pending'), now + BASKET_TASK_MS, `full-${i}`);
    await expect(local.start('queue', url('queue-full'))).rejects.toMatchObject({ code: 'busy' });
  });
  it('истёкшая сессия — 410 владельцу/404 чужому; флаги закрывают чтение и загрузку', async () => {
    await start('ttl-fixture');
    const id = await runLast();
    const disabled = setup({ enabled: false });
    await expect(disabled.read(guest.userId, id)).rejects.toMatchObject({
      code: 'source_unavailable',
    });
    await expect(
      setup({ config: { enabled: true, sources: ['ozon'] } }).start(
        guest.userId,
        url('disabled-fixture'),
      ),
    ).rejects.toThrow('source_unavailable');
    await ctx.valkey.client.del(basketKey(`session:${id}`));
    expect((await call(ctx, guest.token, 'GET', `/api/v1/search/by-basket/${id}`)).statusCode).toBe(
      410,
    );
    expect((await call(ctx, other.token, 'GET', `/api/v1/search/by-basket/${id}`)).statusCode).toBe(
      404,
    );
    const invalid = await call(ctx, guest.token, 'POST', '/api/v1/search/by-basket', {
      body: { url: 'http://127.0.0.1/basket?shareId=private-fixture' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(ctx.logs.text()).not.toContain('private-fixture');
  });
  it('сбой постановки/Valkey не делает внешних запросов и не оставляет активную задачу', async () => {
    const failed = setup({ enqueue: async () => null });
    await expect(failed.start('queue-down', url('down-fixture'))).rejects.toMatchObject({
      code: 'busy',
    });
    expect(await ctx.valkey.client.zcard(basketKey('active:queue-down'))).toBe(0);
    const redis = ctx.valkey.client.duplicate({ lazyConnect: true, enableOfflineQueue: false });
    redis.disconnect();
    try {
      await expect(setup({ redis }).start('redis-down', url('redis-fixture'))).rejects.toThrow();
    } finally {
      redis.disconnect();
    }
    expect(loadBasket).not.toHaveBeenCalled();
    expect(loadProduct).not.toHaveBeenCalled();
  });
});
