import { createHash, randomUUID } from 'node:crypto';
import type { Redis } from 'iovalkey';
import type { SourceProduct } from './extract.ts';
import { PARSER_VERSION } from './extract.ts';
import { resolveProduct } from './index.ts';
import {
  type FailureCode,
  HOSTS,
  inputUrl,
  isShortLink,
  type Marketplace,
  MarketplaceError,
  productLink,
} from './url.ts';

export const SEARCH_TTL = 900;
export const TASK_MS = 20_000;
export const RESOLVE_QUEUE = 'marketplace.resolve';
export interface ResolveJob {
  key: string;
  url: string;
  token: string;
  deadline: number;
}
export interface Ranked {
  id: string;
  score: number;
}
export interface SearchSession {
  url?: string;
  owner: string;
  key: string;
  deadline: number;
  status: 'pending' | 'ready' | 'failed';
  phase?: 'fetching' | 'matching';
  code?: FailureCode;
  source?: SourceProduct;
  ranked?: Ranked[];
  version?: number;
  ranking_version?: string;
}
export type Metadata = { product: SourceProduct } | { code: FailureCode };
export class SearchStoreError extends Error {
  readonly code: 'busy' | 'rate_limited' | 'not_found' | 'expired' | 'version_changed';
  constructor(code: SearchStoreError['code']) {
    super(code);
    this.code = code;
  }
}
export interface SearchConfig {
  enabled: boolean;
  sources: readonly Marketplace[];
}
export function searchConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SearchConfig {
  const sources = (env.MARKETPLACE_SEARCH_SOURCES ?? '').split(',').filter(Boolean);
  if (sources.some((source) => !['wildberries', 'ozon', 'yandex-market'].includes(source)))
    throw new Error('Некорректный MARKETPLACE_SEARCH_SOURCES');
  return { enabled: env.MARKETPLACE_SEARCH_ENABLED === 'true', sources: sources as Marketplace[] };
}
export const storeKey = (key: string) => `marketplace:${key}`;
const metaKey = (key: string) => storeKey(`metadata:${key}`);
const leaseKey = (key: string) => storeKey(`lease:${key}`);
const sessionKey = (id: string) => storeKey(`session:${id}`);
async function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let cancel = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(new MarketplaceError('source_unavailable'));
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
const RELEASE =
  "if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('DEL',KEYS[1]); redis.call('ZREM',KEYS[2],ARGV[2]); return 1 end return 0";
// Всё решение о запуске атомарно для двух API и повторов worker. TTL dedup = TTL session.
const BEGIN = `
local existing=redis.call('GET',KEYS[2])
if existing then return existing end
redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[3])
redis.call('ZREMRANGEBYSCORE',KEYS[5],'-inf',ARGV[3])
local cached=redis.call('EXISTS',KEYS[7])
local loading=redis.call('EXISTS',KEYS[6])
if cached == 0 and redis.call('ZCARD',KEYS[3]) >= 2 then return 'busy' end
if cached == 0 and loading == 0 then
 if redis.call('ZCARD',KEYS[5]) >= 100 then return 'busy' end
 local count=tonumber(redis.call('GET',KEYS[4]) or '0')
 if count >= 5 then return 'rate_limited' end
 redis.call('INCR',KEYS[4]); redis.call('EXPIRE',KEYS[4],60)
 redis.call('SET',KEYS[6],ARGV[5],'PX',20000)
 redis.call('ZADD',KEYS[5],ARGV[4],ARGV[6])
end
redis.call('SET',KEYS[1],ARGV[2],'EX',900)
redis.call('SET',KEYS[8],ARGV[7],'EX',86400)
redis.call('SET',KEYS[2],ARGV[1],'EX',900)
if cached == 0 then redis.call('ZADD',KEYS[3],ARGV[4],ARGV[1]); redis.call('EXPIRE',KEYS[3],900) end
return ARGV[1]`;
export interface SearchStore {
  start(owner: string, raw: string): Promise<{ id: string; status: 'pending' | 'ready' }>;
  read(owner: string, id: string): Promise<SearchSession>;
  run(job: ResolveJob, signal: AbortSignal): Promise<void>;
  refresh(session: SearchSession, version: number): Promise<SearchSession>;
}
export function createSearchStore(options: {
  redis: Redis;
  config: SearchConfig;
  enqueue(job: ResolveJob): Promise<unknown>;
  catalogVersion(): Promise<number>;
  rank(product: SourceProduct): Promise<Ranked[]>;
  rankingVersion: string;
  resolve?: typeof resolveProduct;
  observe?: (event: {
    source: string;
    operation: 'fetch' | 'rank' | 'task' | 'start';
    outcome: string;
    elapsed_ms: number;
    cache_hit?: boolean;
    empty?: boolean;
    queue_size?: number;
  }) => void;
  now?: () => number;
}): SearchStore {
  const { redis, config } = options,
    now = options.now ?? Date.now;
  const get = async <T>(key: string): Promise<T | null> => {
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  };
  async function ranking(
    key: string,
    product: SourceProduct,
    version: number,
    signal?: AbortSignal,
  ): Promise<Ranked[]> {
    const cacheKey = storeKey(`ranking:${options.rankingVersion}:${version}:${key}`);
    const cached = await get<Ranked[]>(cacheKey);
    if (cached) {
      options.observe?.({
        source: product.marketplace,
        operation: 'rank',
        outcome: 'ready',
        elapsed_ms: 0,
        cache_hit: true,
        empty: cached.length === 0,
      });
      return cached;
    }
    const started = now();
    const work = options.rank(product);
    const ranked = await (signal ? bounded(work, signal) : work);
    if (signal?.aborted) throw new MarketplaceError('source_unavailable');
    await redis.set(cacheKey, JSON.stringify(ranked), 'EX', SEARCH_TTL);
    options.observe?.({
      source: product.marketplace,
      operation: 'rank',
      outcome: 'ready',
      elapsed_ms: now() - started,
      cache_hit: false,
      empty: ranked.length === 0,
    });
    return ranked;
  }
  const refresh: SearchStore['refresh'] = async (session, version) => {
    if (!session.source) return session;
    return {
      ...session,
      version,
      ranking_version: options.rankingVersion,
      ranked: await ranking(session.key, session.source, version),
    };
  };
  return {
    refresh,
    async start(owner, raw) {
      if (!config.enabled) throw new MarketplaceError('source_unavailable');
      const url = inputUrl(raw);
      const short = isShortLink(url);
      const direct = short ? null : productLink(url);
      const source = direct?.marketplace ?? HOSTS[url.hostname];
      if (!source || !config.sources.includes(source))
        throw new MarketplaceError('source_unavailable');
      const clean = direct?.canonical_url ?? `${url.origin}${url.pathname}`;
      const key = createHash('sha256')
        .update(`${PARSER_VERSION}:${direct?.key ?? clean}`)
        .digest('hex');
      const id = randomUUID(),
        token = randomUUID(),
        deadline = now() + TASK_MS;
      const session: SearchSession = { owner, key, deadline, url: clean, status: 'pending' };
      const active = storeKey(`active:${owner}`),
        pending = storeKey('pending');
      const result = (await redis.eval(
        BEGIN,
        8,
        sessionKey(id),
        storeKey(`dedup:${owner}:${key}`),
        active,
        storeKey(`rate:${owner}:${Math.floor(now() / 60000)}`),
        pending,
        leaseKey(key),
        metaKey(key),
        storeKey(`owner:${id}`),
        id,
        JSON.stringify(session),
        now(),
        deadline,
        token,
        key,
        owner,
      )) as string;
      if (result === 'busy' || result === 'rate_limited') throw new SearchStoreError(result);
      if (result !== id) {
        const current = await this.read(owner, result);
        if (current.status === 'failed' && (await redis.get(metaKey(key))) === null) {
          await redis.eval(
            "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
            1,
            storeKey(`dedup:${owner}:${key}`),
            result,
          );
          return this.start(owner, raw);
        }
        return { id: result, status: current.status === 'ready' ? 'ready' : 'pending' };
      }
      if ((await redis.get(leaseKey(key))) === token) {
        try {
          const sent = await options.enqueue({ key, url: clean, token, deadline });
          if (sent === null) throw new Error('queue');
        } catch {
          await redis.set(metaKey(key), JSON.stringify({ code: 'source_unavailable' }), 'EX', 120);
          await redis.eval(RELEASE, 2, leaseKey(key), pending, token, key);
        }
      }
      const current = await this.read(owner, id);
      options.observe?.({
        source,
        operation: 'start',
        outcome: current.status,
        elapsed_ms: 0,
        cache_hit: current.status !== 'pending',
        queue_size: await redis.zcard(pending),
      });
      return { id, status: current.status === 'ready' ? 'ready' : 'pending' };
    },
    async read(owner, id) {
      let session = await get<SearchSession>(sessionKey(id));
      if (!session) {
        if ((await redis.get(storeKey(`owner:${id}`))) === owner)
          throw new SearchStoreError('expired');
        throw new SearchStoreError('not_found');
      }
      if (session.owner !== owner) throw new SearchStoreError('not_found');
      const version = await options.catalogVersion();
      if (
        session.status === 'ready' &&
        (session.version !== version || session.ranking_version !== options.rankingVersion)
      ) {
        session = await refresh(session, version);
        if ((await redis.set(sessionKey(id), JSON.stringify(session), 'KEEPTTL', 'XX')) === null)
          throw new SearchStoreError('expired');
      }
      if (session.status !== 'pending') return session;
      const metadata = await get<Metadata>(metaKey(session.key));
      if (metadata && 'product' in metadata)
        session = {
          ...session,
          status: 'ready',
          source: metadata.product,
          version,
          ranking_version: options.rankingVersion,
          ranked: await ranking(session.key, metadata.product, version),
        };
      else if (metadata && 'code' in metadata)
        session = { ...session, status: 'failed', code: metadata.code };
      else if (now() >= session.deadline)
        session = { ...session, status: 'failed', code: 'source_unavailable' };
      if (
        session.status === 'pending' &&
        (await redis.get(storeKey(`stage:${session.key}`))) === 'matching'
      )
        session = { ...session, phase: 'matching' };
      if (session.status !== 'pending') {
        if ((await redis.set(sessionKey(id), JSON.stringify(session), 'KEEPTTL', 'XX')) === null)
          throw new SearchStoreError('expired');
        await redis.zrem(storeKey(`active:${owner}`), id);
      }
      return session;
    },
    async run(job, signal) {
      if (
        !config.enabled ||
        job.deadline <= now() ||
        (await redis.get(leaseKey(job.key))) !== job.token
      )
        return;
      const source = HOSTS[inputUrl(job.url).hostname];
      if (!source) return;
      if (!config.sources.includes(source)) return;
      const start = now();
      // Распределённые пределы: две загрузки всего и одна на источник.
      const slots = storeKey('downloads'),
        domain = storeKey(`domain:${source}`);
      const acquire = `redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',ARGV[1]); if redis.call('ZCARD',KEYS[1])>=2 or redis.call('EXISTS',KEYS[2])==1 then return 0 end; redis.call('SET',KEYS[2],ARGV[3],'PX',20000); redis.call('ZADD',KEYS[1],ARGV[2],ARGV[3]); return 1`;
      let acquired = false;
      let outcome = 'source_unavailable';
      const taskSignal = AbortSignal.any([
        signal,
        AbortSignal.timeout(Math.max(1, job.deadline - now())),
      ]);
      try {
        while (now() < job.deadline && !taskSignal.aborted) {
          acquired =
            Number(await redis.eval(acquire, 2, slots, domain, now(), job.deadline, job.token)) ===
            1;
          if (acquired) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        if (acquired && (await redis.get(leaseKey(job.key))) !== job.token) return;
        if (!acquired || taskSignal.aborted) throw new MarketplaceError('source_unavailable');
        const product = await bounded(
          (options.resolve ?? resolveProduct)(job.url, taskSignal),
          taskSignal,
        );
        options.observe?.({
          source,
          operation: 'fetch',
          outcome: 'ready',
          elapsed_ms: now() - start,
        });
        if (taskSignal.aborted) throw new MarketplaceError('source_unavailable');
        await redis.eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('SET',KEYS[2],'matching','EX',20) end return 0",
          2,
          leaseKey(job.key),
          storeKey(`stage:${job.key}`),
          job.token,
        );
        const version = await options.catalogVersion();
        await ranking(job.key, product, version, taskSignal);
        if (taskSignal.aborted) throw new MarketplaceError('source_unavailable');
        await redis.eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) end return 0",
          2,
          leaseKey(job.key),
          metaKey(job.key),
          job.token,
          JSON.stringify({ product }),
          86400,
        );
        outcome = 'ready';
      } catch (error) {
        const code = error instanceof MarketplaceError ? error.code : 'source_unavailable';
        await redis.eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) end return 0",
          2,
          leaseKey(job.key),
          metaKey(job.key),
          job.token,
          JSON.stringify({ code }),
          120,
        );
        outcome = code;
      } finally {
        if (acquired) await redis.eval(RELEASE, 2, domain, slots, job.token, job.token);
        await redis.eval(RELEASE, 2, leaseKey(job.key), storeKey('pending'), job.token, job.key);
        options.observe?.({ source, operation: 'task', outcome, elapsed_ms: now() - start });
      }
    },
  };
}
