import { encodeCursor } from '@tema/contracts';
import { rankSimilar } from '@tema/db';
import { RANKING_VERSION } from '@tema/domain';
import { MarketplaceError, productLink, type SourceProduct } from '@tema/marketplaces';
import {
  createSearchStore,
  RESOLVE_QUEUE,
  type ResolveJob,
  type SearchStore,
  storeKey,
} from '@tema/marketplaces/service';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

let ctx: TestContext, store: SearchStore, boss: PgBoss, guest: SignedIn, other: SignedIn;
const jobs: ResolveJob[] = [],
  resolve = vi.fn();
let now = Date.now();
const url = 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147';
const source: SourceProduct = {
  ...productLink(new URL(url)),
  title: 'Пижама женская хлопок',
  attributes: {},
  extraction_method: 'json-ld',
  parser_version: '1',
  fetched_at: new Date().toISOString(),
};
beforeAll(async () => {
  const delegate: SearchStore = {
    start: (...args) => store.start(...args),
    read: (...args) => store.read(...args),
    run: (...args) => store.run(...args),
    refresh: (...args) => store.refresh(...args),
  };
  ctx = await createTestContext({ deps: { marketplace: delegate } });
  await relaxRateLimits(ctx.db);
  const root = await insertCategory(ctx.db, 'Женщинам', null),
    sub = await insertCategory(ctx.db, 'Пижамы', root);
  const supplier = await insertSupplier(ctx.db, {
    name: 'Секретный поставщик',
    description: 'не отдавать',
  });
  for (let i = 0; i < 35; i++)
    await insertProduct(ctx.db, {
      title: `Пижама женская хлопок ${i}`,
      supplierId: supplier,
      categoryId: sub,
      price: 50000,
      images: ['test.png'],
    });
  await insertProduct(ctx.db, {
    title: 'Пижама женская черновик',
    supplierId: supplier,
    categoryId: sub,
    price: 100,
    status: 'draft',
  });
  await insertProduct(ctx.db, {
    title: 'Платье женское',
    supplierId: supplier,
    categoryId: sub,
    price: 100,
  });
  boss = new PgBoss({
    connectionString: ctx.testDb.connectionString,
    schema: 'marketplace_test',
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => {});
  await boss.start();
  await boss.createQueue(RESOLVE_QUEUE, { retryLimit: 0, expireInSeconds: 20 });
  store = createSearchStore({
    rankingVersion: RANKING_VERSION,
    redis: ctx.valkey.client,
    config: { enabled: true, sources: ['yandex-market'] },
    now: () => now,
    enqueue: async (job) => {
      jobs.push(job);
      return boss.send(RESOLVE_QUEUE, job);
    },
    catalogVersion: async () =>
      (await ctx.db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
        .catalog_version,
    rank: (product) => rankSimilar(ctx.db, product.title),
    resolve,
  });
  guest = await signIn(ctx);
  other = await signIn(ctx);
  resolve.mockImplementation(async () => source);
});
afterAll(async () => {
  await boss?.stop({ graceful: false });
  await ctx?.close();
});
async function start(user = guest, path = url) {
  const response = await call(ctx, user.token, 'POST', '/api/v1/search/by-link', {
    body: { url: path },
  });
  expect(response.statusCode).toBe(202);
  return response.json().search_id as string;
}
describe('API / worker / БД / Valkey, этап 7', () => {
  it('атомарные лимиты: активные, 5/мин, очередь 100; без Redis нет постановки', async () => {
    const redis = ctx.valkey.client.duplicate({ keyPrefix: `${ctx.valkey.prefix}limits:` });
    const queued = vi.fn(async () => true);
    const limited = createSearchStore({
      rankingVersion: RANKING_VERSION,
      redis,
      config: { enabled: true, sources: ['yandex-market'] },
      enqueue: queued,
      catalogVersion: async () => 1,
      rank: async () => [],
    });
    try {
      for (let i = 0; i < 2; i++)
        await limited.start('active', `https://market.yandex.ru/card/limits/${700 + i}`);
      await expect(
        limited.start('active', 'https://market.yandex.ru/card/limits/702'),
      ).rejects.toMatchObject({ code: 'busy' });
      for (let i = 0; i < 5; i++) {
        await limited.start('rate', `https://market.yandex.ru/card/limits/${800 + i}`);
        await redis.del(storeKey('active:rate'));
      }
      await expect(
        limited.start('rate', 'https://market.yandex.ru/card/limits/805'),
      ).rejects.toMatchObject({ code: 'rate_limited' });
      for (let i = 0; i < 100; i++)
        await redis.zadd(storeKey('pending'), Date.now() + 20000, `full-${i}`);
      await expect(
        limited.start('global', 'https://market.yandex.ru/card/limits/900'),
      ).rejects.toMatchObject({ code: 'busy' });
      const before = queued.mock.calls.length;
      redis.disconnect();
      await expect(
        limited.start('down', 'https://market.yandex.ru/card/limits/901'),
      ).rejects.toThrow();
      expect(queued.mock.calls.length).toBe(before);
    } finally {
      redis.disconnect();
    }
  });
  it('два API и два пользователя дедуплицируют внешнюю загрузку, владелец и текущие DTO', async () => {
    const ids = await Promise.all([start(), start(), start(other)]);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(jobs).toHaveLength(1);
    await expect(store.read(other.userId, ids[0] as string)).rejects.toMatchObject({
      code: 'not_found',
    });
    const job = jobs[0];
    expect(job).toBeDefined();
    if (!job) throw new Error('job');
    // Настоящая очередь pg-boss, обработчик подменяет только внешний сайт.
    await boss.work<ResolveJob>(RESOLVE_QUEUE, { pollingIntervalSeconds: 0.5 }, async (records) => {
      for (const record of records) await store.run(record.data, record.signal);
    });
    await vi.waitFor(
      async () => expect((await store.read(guest.userId, ids[0] as string)).status).toBe('ready'),
      { timeout: 5000 },
    );
    expect(resolve).toHaveBeenCalledTimes(1);
    const ready = await call(ctx, guest.token, 'GET', `/api/v1/search/by-link/${ids[0]}?limit=30`);
    expect(ready.statusCode).toBe(200);
    expect(ready.headers['cache-control']).toBe('private, no-store');
    const body = ready.json();
    expect(body.items).toHaveLength(30);
    expect(body.next_cursor).toBeTruthy();
    expect(JSON.stringify(body)).not.toContain('Секретный поставщик');
    expect(JSON.stringify(body)).not.toContain('черновик');
    const next = await call(
      ctx,
      guest.token,
      'GET',
      `/api/v1/search/by-link/${ids[0]}?cursor=${body.next_cursor}`,
    );
    expect(next.json().items).toHaveLength(5);
    expect(new Set([...body.items, ...next.json().items].map((item) => item.id)).size).toBe(35);
    const first = body.items[0].id;
    await ctx.db
      .updateTable('products')
      .set({ price_rub: 12345 })
      .where('id', '=', first)
      .execute();
    const changed = await call(
      ctx,
      guest.token,
      'GET',
      `/api/v1/search/by-link/${ids[0]}?cursor=${body.next_cursor}`,
    );
    expect(changed.statusCode).toBe(409);
    const fresh = await call(ctx, guest.token, 'GET', `/api/v1/search/by-link/${ids[0]}`);
    expect(fresh.json().items.find((item: { id: string }) => item.id === first).price).toBe(12345);
    const key = storeKey(`session:${ids[0]}`);
    const saved = JSON.parse((await ctx.valkey.client.get(key)) ?? '{}');
    await ctx.valkey.client.set(
      key,
      JSON.stringify({ ...saved, ranking_version: 'old' }),
      'KEEPTTL',
    );
    const oldRankCursor = encodeCursor([ids[0] as string, fresh.json().catalog_version, 30, 'old']);
    const rankChanged = await call(
      ctx,
      guest.token,
      'GET',
      `/api/v1/search/by-link/${ids[0]}?cursor=${oldRankCursor}`,
    );
    expect(rankChanged.statusCode).toBe(409);
    expect((await store.read(guest.userId, ids[0] as string)).ranking_version).toBe(
      RANKING_VERSION,
    );
    const foreign = await call(ctx, other.token, 'GET', `/api/v1/search/by-link/${ids[0]}`);
    expect(foreign.statusCode).toBe(404);
  });
  it('артикул WB и ссылка дедуплицируются в API/worker; авторизация и флаг источника сохраняются', async () => {
    const article = '103366108';
    const direct = `https://www.wildberries.ru/catalog/${article}/detail.aspx`;
    const before = jobs.length;
    const disabled = await call(ctx, guest.token, 'POST', '/api/v1/search/by-link', {
      body: { url: article },
    });
    expect(disabled.statusCode).toBe(503);
    expect(disabled.json().code).toBe('source_unavailable');
    expect(jobs).toHaveLength(before);
    const unauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/by-link',
      payload: { url: article },
    });
    expect(unauth.statusCode).toBe(401);

    const original = store;
    const redis = ctx.valkey.client.duplicate({ keyPrefix: `${ctx.valkey.prefix}article:` });
    const queued: ResolveJob[] = [];
    const resolved = vi.fn(
      async (): Promise<SourceProduct> => ({
        ...source,
        ...productLink(new URL(direct)),
        title: 'Джемпер трикотажный, тонкий пуловер с принтом',
        extraction_method: 'wb-cdn',
      }),
    );
    store = createSearchStore({
      redis,
      rankingVersion: RANKING_VERSION,
      config: { enabled: true, sources: ['wildberries'] },
      enqueue: async (job) => {
        queued.push(job);
        return true;
      },
      catalogVersion: async () => 1,
      rank: (product) => rankSimilar(ctx.db, product.title),
      resolve: resolved,
    });
    try {
      for (const invalid of ['0', '1'.repeat(25)]) {
        const response = await call(ctx, guest.token, 'POST', '/api/v1/search/by-link', {
          body: { url: invalid },
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().code).toBe('invalid_url');
      }
      expect(queued).toHaveLength(0);
      const [byArticle, byLink] = await Promise.all([start(guest, article), start(guest, direct)]);
      expect(byArticle).toBe(byLink);
      expect(queued).toHaveLength(1);
      const job = queued[0];
      if (!job) throw new Error('job');
      expect(job.url).toBe(direct);
      await store.run(job, AbortSignal.timeout(5000));
      expect(resolved).toHaveBeenCalledTimes(1);
      expect(resolved).toHaveBeenCalledWith(direct, expect.any(AbortSignal));
      const ready = await call(ctx, guest.token, 'GET', `/api/v1/search/by-link/${byArticle}`);
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toMatchObject({
        status: 'ready',
        source: { marketplace: 'wildberries', product_id: article, canonical_url: direct },
        items: [],
      });
      const foreign = await call(ctx, other.token, 'GET', `/api/v1/search/by-link/${byArticle}`);
      expect(foreign.statusCode).toBe(404);
    } finally {
      store = original;
      redis.disconnect();
    }
  });
  it('сбой/потеря metadata и worker не оставляет вечный pending; владельцу expired, чужому 404', async () => {
    const id = await start(guest, 'https://market.yandex.ru/card/other/4715107148');
    // Задача уже старше deadline: worker не обращается к источнику.
    const count = resolve.mock.calls.length;
    now += 21000;
    const job = jobs.at(-1);
    if (!job) throw new Error('job');
    await store.run(job, AbortSignal.timeout(100));
    expect(resolve.mock.calls.length).toBe(count);
    expect((await store.read(guest.userId, id)).status).toBe('failed');
    await ctx.valkey.client.del(storeKey(`session:${id}`));
    const expired = await call(ctx, guest.token, 'GET', `/api/v1/search/by-link/${id}`);
    expect(expired.statusCode).toBe(410);
    const foreign = await call(ctx, other.token, 'GET', `/api/v1/search/by-link/${id}`);
    expect(foreign.statusCode).toBe(404);
  });
  it('ввод/disabled/SSRF не создаёт задачу; ошибки типизированы', async () => {
    const before = jobs.length;
    for (const raw of [
      'https://ozon.ru.evil.com/product/123/',
      'https://market.yandex.ru/search?text=foo',
      `${url} ${url}`,
    ]) {
      const response = await call(ctx, guest.token, 'POST', '/api/v1/search/by-link', {
        body: { url: raw },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().status).toBe('failed');
    }
    const disabled = await call(ctx, guest.token, 'POST', '/api/v1/search/by-link', {
      body: { url: 'https://ozon.ru/product/123/' },
    });
    expect(disabled.statusCode).toBe(503);
    expect(jobs).toHaveLength(before);
    const unauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/by-link',
      payload: { url },
    });
    expect(unauth.statusCode).toBe(401);
  });
  it('ошибка источника кэшируется; повтор задачи не грузит источник', async () => {
    const id = await start(other, 'https://market.yandex.ru/card/bad/999');
    const job = jobs.at(-1);
    if (!job) throw new Error('job');
    resolve.mockRejectedValueOnce(new MarketplaceError('title_not_found'));
    await store.run(job, AbortSignal.timeout(5000));
    const calls = resolve.mock.calls.length;
    await store.run(job, AbortSignal.timeout(5000));
    expect(resolve.mock.calls.length).toBe(calls);
    expect(await store.read(other.userId, id)).toMatchObject({
      status: 'failed',
      code: 'title_not_found',
    });
  });
  it('после истечения кэша ошибки возможен новый запрос; товар без аналога — ready с пустыми items', async () => {
    const first = await start(other, 'https://market.yandex.ru/card/empty/998');
    const job = jobs.at(-1);
    if (!job) throw new Error('job');
    resolve.mockRejectedValueOnce(new MarketplaceError('source_unavailable'));
    await store.run(job, AbortSignal.timeout(5000));
    expect((await store.read(other.userId, first)).status).toBe('failed');
    // Эквивалент истечения TTL 120 с, без ожидания и обращения к внешнему сайту.
    await ctx.valkey.client.del(storeKey(`metadata:${job.key}`));
    const second = await start(other, 'https://market.yandex.ru/card/empty/998');
    expect(second).not.toBe(first);
    resolve.mockResolvedValueOnce({ ...source, title: 'Microsoft Windows электронный ключ' });
    const retryJob = jobs.at(-1);
    if (!retryJob) throw new Error('job');
    await store.run(retryJob, AbortSignal.timeout(5000));
    const result = await call(ctx, other.token, 'GET', `/api/v1/search/by-link/${second}`);
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({ status: 'ready', items: [], next_cursor: null });
  });
  it('параллельный повтор worker не загружает источник дважды; fetching → matching → ready', async () => {
    const redis = ctx.valkey.client.duplicate({ keyPrefix: `${ctx.valkey.prefix}phases:` });
    let job: ResolveJob | undefined;
    let finishRank = () => {};
    const ranked = new Promise<[]>((done) => {
      finishRank = () => done([]);
    });
    const resolved = vi.fn(async () => source);
    const phases = createSearchStore({
      redis,
      rankingVersion: RANKING_VERSION,
      config: { enabled: true, sources: ['yandex-market'] },
      enqueue: async (queued) => {
        job = queued;
        return true;
      },
      catalogVersion: async () => 1,
      rank: async () => ranked,
      resolve: resolved,
    });
    try {
      const { id } = await phases.start('owner', url);
      expect(await phases.read('owner', id)).toMatchObject({ status: 'pending', url });
      if (!job) throw new Error('job');
      const runs = Promise.all([
        phases.run(job, AbortSignal.timeout(5000)),
        phases.run(job, AbortSignal.timeout(5000)),
      ]);
      await vi.waitFor(async () =>
        expect(await phases.read('owner', id)).toMatchObject({
          status: 'pending',
          phase: 'matching',
        }),
      );
      finishRank();
      await runs;
      expect(resolved).toHaveBeenCalledTimes(1);
      expect(await phases.read('owner', id)).toMatchObject({ status: 'ready', ranked: [] });
    } finally {
      finishRank();
      redis.disconnect();
    }
  });
  it('прерывание задачи ограничивает зависший подбор и завершает поиск ошибкой', async () => {
    const redis = ctx.valkey.client.duplicate({ keyPrefix: `${ctx.valkey.prefix}abort:` });
    let job: ResolveJob | undefined;
    const aborted = createSearchStore({
      redis,
      rankingVersion: RANKING_VERSION,
      config: { enabled: true, sources: ['yandex-market'] },
      enqueue: async (queued) => {
        job = queued;
        return true;
      },
      catalogVersion: async () => 1,
      rank: async () => new Promise(() => {}),
      resolve: async () => source,
    });
    try {
      const { id } = await aborted.start('owner', url);
      if (!job) throw new Error('job');
      await aborted.run(job, AbortSignal.timeout(20));
      expect(await aborted.read('owner', id)).toMatchObject({
        status: 'failed',
        code: 'source_unavailable',
      });
      expect(await redis.zcard(storeKey('pending'))).toBe(0);
    } finally {
      redis.disconnect();
    }
  });
});
