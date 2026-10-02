import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { MarketplaceError, productLink, type SourceProduct } from '@tema/marketplaces';
import { createPublicProductCache, publicProductKey } from '@tema/marketplaces/public-products';
import {
  createSearchStore,
  type Ranked,
  type ResolveJob,
  storeKey,
} from '@tema/marketplaces/service';
import { Redis } from 'iovalkey';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const prefix = `tema-basket-cache-test:${randomUUID()}:`;
const redis = new Redis(process.env.TEST_VALKEY_URL ?? 'redis://localhost:6379/1', {
  keyPrefix: prefix,
  maxRetriesPerRequest: 1,
  connectTimeout: 1500,
  commandTimeout: 1500,
});
redis.on('error', () => {});
async function cleanup() {
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
    if (keys.length) await redis.del(...keys.map((key) => key.slice(prefix.length)));
    cursor = next;
  } while (cursor !== '0');
}
beforeAll(async () => {
  await redis.ping();
});
beforeEach(cleanup);
afterAll(async () => {
  try {
    await cleanup();
  } finally {
    redis.disconnect();
  }
});
const config = { enabled: true, sources: ['wildberries'] as const };
const ranked: Ranked[] = Array.from({ length: 20 }, () => ({ id: randomUUID(), score: 10 }));
function product(raw: string): SourceProduct {
  return {
    ...productLink(new URL(raw)),
    title: 'Джемпер трикотажный',
    attributes: {},
    extraction_method: 'wb-cdn',
    parser_version: '1',
    fetched_at: new Date().toISOString(),
  };
}
const direct = (id: string) => `https://www.wildberries.ru/catalog/${id}/detail.aspx`;
function setup(
  resolveSource: (raw: string, signal: AbortSignal) => Promise<SourceProduct> = async (raw) =>
    product(raw),
) {
  const resolve = vi.fn(resolveSource);
  const rank = vi.fn(async () => ranked);
  const cache = createPublicProductCache({ redis, config, resolve, rank, rankingVersion: '2' });
  const jobs: ResolveJob[] = [];
  const single = createSearchStore({
    redis,
    config,
    resolve,
    rank,
    rankingVersion: '2',
    catalogVersion: async () => 1,
    enqueue: async (job) => {
      jobs.push(job);
      return true;
    },
  });
  return { resolve, rank, cache, jobs, single };
}
describe('корзина и одиночный поиск: настоящий общий Valkey', () => {
  it('публичные метаданные/ranking корзины используются одиночным поиском без HTTP/очереди', async () => {
    const ctx = setup();
    const source = await ctx.cache.resolve('1', AbortSignal.timeout(3000));
    await ctx.cache.rank(source, 1, AbortSignal.timeout(3000));
    const result = await ctx.single.start('owner', '1');
    const session = await ctx.single.read('owner', result.id);
    expect(session.status).toBe('ready');
    expect(session.ranked).toHaveLength(20);
    expect(ctx.jobs).toHaveLength(0);
    expect(ctx.resolve).toHaveBeenCalledTimes(1);
    expect(ctx.rank).toHaveBeenCalledTimes(1);
  });
  it('корзина использует метаданные/ranking одиночного worker, версия каталога меняет ranking', async () => {
    const ctx = setup();
    await ctx.single.start('owner', '1');
    const job = ctx.jobs[0];
    if (!job) throw new Error('job');
    await ctx.single.run(job, AbortSignal.timeout(3000));
    const source = await ctx.cache.resolve('1', AbortSignal.timeout(3000));
    expect(await ctx.cache.rank(source, 1, AbortSignal.timeout(3000))).toHaveLength(20);
    expect(ctx.resolve).toHaveBeenCalledTimes(1);
    expect(ctx.rank).toHaveBeenCalledTimes(1);
    await ctx.cache.rank(source, 2, AbortSignal.timeout(3000));
    expect(ctx.rank).toHaveBeenCalledTimes(2);
  });
  it('одиночный старт во время загрузки корзиной ждёт её lease, не создавая дубль', async () => {
    let release = (_product: SourceProduct) => {};
    const resolve = vi.fn(
      (raw: string) =>
        new Promise<SourceProduct>((done) => {
          release = () => done(product(raw));
        }),
    );
    const ctx = setup(resolve);
    const loading = ctx.cache.resolve('1', AbortSignal.timeout(3000));
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(1));
    const result = await ctx.single.start('owner', '1');
    expect(result.status).toBe('pending');
    expect(ctx.jobs).toHaveLength(0);
    release(product(direct('1')));
    await loading;
    expect((await ctx.single.read('owner', result.id)).status).toBe('ready');
  });
  it('семофор общий: одна внешняя загрузка WB, lease/slots освобождаются', async () => {
    let active = 0,
      peak = 0;
    const resolve = vi.fn(async (raw: string) => {
      active++;
      peak = Math.max(peak, active);
      await pause(30);
      active--;
      return product(raw);
    });
    const ctx = setup(resolve);
    await Promise.all(
      ['1', '2', '3'].map((id) => ctx.cache.resolve(id, AbortSignal.timeout(3000))),
    );
    expect(peak).toBe(1);
    expect(await redis.zcard(storeKey('downloads'))).toBe(0);
    expect(await redis.get(storeKey('domain:wildberries'))).toBeNull();
  });
  it('ожидающая одиночная задача выполняется до следующей внешней загрузки корзины', async () => {
    const ctx = setup();
    await ctx.single.start('owner', '1');
    const loading = ctx.cache.resolve('2', AbortSignal.timeout(3000));
    await vi.waitFor(async () =>
      expect(await redis.get(storeKey(`lease:${publicProductKey(direct('2'))}`))).toBeTruthy(),
    );
    expect(ctx.resolve).not.toHaveBeenCalled();
    const job = ctx.jobs[0];
    if (!job) throw new Error('job');
    await ctx.single.run(job, AbortSignal.timeout(3000));
    await loading;
    expect(ctx.resolve.mock.calls.map(([url]) => url)).toEqual([direct('1'), direct('2')]);
  });
  it('отмена не отравляет публичный кэш ошибкой и освобождает semaphore/lease', async () => {
    const ctx = setup(vi.fn(() => new Promise<SourceProduct>(() => undefined)));
    const signal = new AbortController();
    const work = ctx.cache.resolve('1', signal.signal);
    const rejected = expect(work).rejects.toThrow();
    await vi.waitFor(() => expect(ctx.resolve).toHaveBeenCalledTimes(1));
    signal.abort();
    await rejected;
    const key = publicProductKey(direct('1'));
    expect(await redis.get(storeKey(`metadata:${key}`))).toBeNull();
    expect(await redis.get(storeKey(`lease:${key}`))).toBeNull();
    expect(await redis.zcard(storeKey('downloads'))).toBe(0);
    await ctx.single.start('owner', '1');
    expect(ctx.jobs).toHaveLength(1);
  });
  it('подтверждённая ошибка карточки кэшируется; отключённый WB не читает даже успешный кэш', async () => {
    const ctx = setup(
      vi.fn(async () => {
        throw new MarketplaceError('title_not_found');
      }),
    );
    for (let i = 0; i < 2; i++)
      await expect(ctx.cache.resolve('1', AbortSignal.timeout(3000))).rejects.toThrow(
        'title_not_found',
      );
    expect(ctx.resolve).toHaveBeenCalledTimes(1);
    const good = setup();
    await good.cache.resolve('2', AbortSignal.timeout(3000));
    const disabled = createPublicProductCache({
      redis,
      config: { enabled: false, sources: ['wildberries'] },
      rank: good.rank,
      rankingVersion: '2',
    });
    await expect(disabled.resolve('2', AbortSignal.timeout(3000))).rejects.toThrow(
      'source_unavailable',
    );
  });
});
