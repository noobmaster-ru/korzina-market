import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import type { Redis } from 'iovalkey';
import {
  BasketError,
  type BasketFailureCode,
  basketLink,
  resolveBasket,
  type SourceBasket,
} from './basket.ts';
import {
  abortable,
  type MatchedBasketItem,
  matchBasket,
  selectBasketProducts,
} from './basket-matching.ts';
import type { SourceProduct } from './extract.ts';
import { createPublicProductCache, withBasketSourceSlot } from './public-products.ts';
import { type Ranked, type SearchConfig, SearchStoreError, storeKey } from './service.ts';

export const BASKET_QUEUE = 'marketplace.basket';
export const BASKET_TASK_MS = 120_000;
export const basketKey = (key: string) => storeKey(`basket:${key}`);
export function basketEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (env.BASKET_SEARCH_ENABLED && !['true', 'false'].includes(env.BASKET_SEARCH_ENABLED))
    throw new Error('Некорректный BASKET_SEARCH_ENABLED');
  return env.BASKET_SEARCH_ENABLED === 'true';
}
// URL и состав остаются в короткой приватной сессии Valkey, не в pg-boss/логах.
export interface BasketJob {
  id: string;
  token: string;
  deadline: number;
}
export interface BasketSession {
  id: string;
  owner: string;
  url: string;
  key: string;
  token: string;
  deadline: number;
  status: 'pending' | 'ready' | 'failed';
  phase: 'fetching' | 'matching';
  completed: number;
  total: number | null;
  basket?: SourceBasket;
  items?: MatchedBasketItem[];
  code?: BasketFailureCode;
  version?: number;
  ranking_version?: string;
}
export interface BasketStore {
  start(owner: string, raw: string): Promise<{ id: string; status: 'pending' | 'ready' }>;
  read(owner: string, id: string): Promise<BasketSession>;
  run(job: BasketJob, signal: AbortSignal): Promise<void>;
}
const BEGIN = `
local old=redis.call('GET',KEYS[2])
if old then return old end
redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[3])
redis.call('ZREMRANGEBYSCORE',KEYS[4],'-inf',ARGV[3])
if redis.call('ZCARD',KEYS[3])>=1 or redis.call('ZCARD',KEYS[4])>=20 then return 'busy' end
if tonumber(redis.call('GET',KEYS[5]) or '0')>=3 then return 'rate_limited' end
redis.call('INCR',KEYS[5]); redis.call('EXPIRE',KEYS[5],60)
redis.call('SET',KEYS[1],ARGV[2],'EX',900)
redis.call('SET',KEYS[2],ARGV[1],'EX',900)
redis.call('SET',KEYS[6],ARGV[5],'EX',86400)
redis.call('ZADD',KEYS[3],ARGV[4],ARGV[1]); redis.call('EXPIRE',KEYS[3],900)
redis.call('ZADD',KEYS[4],ARGV[4],ARGV[1]); redis.call('EXPIRE',KEYS[4],900)
return ARGV[1]`;
const SAVE = `
local raw=redis.call('GET',KEYS[1]); if not raw then return 0 end
local old=cjson.decode(raw)
if old.token~=ARGV[1] or old.status~='pending' then return 0 end
redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL','XX')
if ARGV[3]=='1' then redis.call('ZREM',KEYS[2],ARGV[4]); redis.call('ZREM',KEYS[3],ARGV[4]) end
return 1`;
const CLAIM = `
local raw=redis.call('GET',KEYS[1]); if not raw then return -1 end
local current=cjson.decode(raw)
if current.status~='pending' or current.token~=ARGV[1] or current.deadline<=tonumber(ARGV[2]) then return -1 end
if redis.call('EXISTS',KEYS[2])==1 then return 0 end
redis.call('SET',KEYS[2],ARGV[1],'PX',ARGV[3]); return 1`;
const DELETE_IF =
  "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";

export function createBasketStore(options: {
  redis: Redis;
  enabled: boolean;
  config: SearchConfig;
  enqueue(job: BasketJob): Promise<unknown>;
  catalogVersion(): Promise<number>;
  rankingVersion: string;
  rank(source: SourceProduct): Promise<Ranked[]>;
  resolve?: (raw: string, signal: AbortSignal) => Promise<SourceProduct>;
  resolveBasket?: typeof resolveBasket;
  now?: () => number;
  observe?: (event: {
    outcome: string;
    elapsed_ms: number;
    total: number;
    matched: number;
  }) => void;
}): BasketStore {
  const { redis } = options;
  const now = options.now ?? Date.now;
  const check = () => {
    if (
      !options.enabled ||
      !options.config.enabled ||
      !options.config.sources.includes('wildberries')
    )
      throw new BasketError('source_unavailable');
  };
  const get = async (id: string): Promise<BasketSession | null> => {
    const raw = await redis.get(basketKey(`session:${id}`));
    return raw ? (JSON.parse(raw) as BasketSession) : null;
  };
  const save = async (session: BasketSession): Promise<boolean> =>
    Number(
      await redis.eval(
        SAVE,
        3,
        basketKey(`session:${session.id}`),
        basketKey(`active:${session.owner}`),
        basketKey('pending'),
        session.token,
        JSON.stringify(session),
        session.status === 'pending' ? '0' : '1',
        session.id,
      ),
    ) === 1;
  const partial = (session: BasketSession): BasketSession => {
    if (!session.basket) return { ...session, status: 'failed', code: 'source_unavailable' };
    const completed = new Map(session.items?.map((item) => [item.line_id, item]));
    const known = new Map(session.items?.map((item) => [item.product_id, item]));
    const items: MatchedBasketItem[] = session.basket.items.map(
      (row) =>
        completed.get(row.line_id) ?? {
          ...(known.get(row.product_id) ?? {
            ranked: [],
            selected: null,
            code: 'source_unavailable' as const,
          }),
          ...row,
        },
    );
    const selected = selectBasketProducts(
      items.map((row) => ({ group: `${row.product_id}:${row.variant_id}`, ranked: row.ranked })),
    );
    return {
      ...session,
      status: 'ready',
      completed: items.length,
      items: items.map((row, i) => ({ ...row, selected: selected[i] ?? null })),
    };
  };
  const cache = createPublicProductCache({
    redis,
    config: options.config,
    rankingVersion: options.rankingVersion,
    rank: options.rank,
    ...(options.resolve ? { resolve: options.resolve } : {}),
    now,
  });
  const store: BasketStore = {
    async start(owner, raw) {
      check();
      const url = basketLink(raw).canonical_url;
      const key = createHash('sha256').update(url).digest('hex');
      const dedup = basketKey(`dedup:${owner}:${key}`);
      const existing = await redis.get(dedup);
      if (existing) {
        const session = await store.read(owner, existing);
        if (
          session.status === 'pending' ||
          (session.status === 'ready' &&
            session.version === (await options.catalogVersion()) &&
            session.ranking_version === options.rankingVersion)
        )
          return { id: existing, status: session.status };
        // Явный повтор после ошибки/смены каталога создаёт новую приватную задачу.
        await redis.eval(DELETE_IF, 1, dedup, existing);
      }
      const id = randomUUID(),
        token = randomUUID(),
        deadline = now() + BASKET_TASK_MS;
      const session: BasketSession = {
        id,
        owner,
        url,
        key,
        token,
        deadline,
        status: 'pending',
        phase: 'fetching',
        completed: 0,
        total: null,
      };
      const result = String(
        await redis.eval(
          BEGIN,
          6,
          basketKey(`session:${id}`),
          dedup,
          basketKey(`active:${owner}`),
          basketKey('pending'),
          basketKey(`rate:${owner}:${Math.floor(now() / 60000)}`),
          basketKey(`owner:${id}`),
          id,
          JSON.stringify(session),
          now(),
          deadline,
          owner,
        ),
      );
      if (result === 'busy' || result === 'rate_limited') throw new SearchStoreError(result);
      if (result !== id) {
        const other = await store.read(owner, result);
        return { id: result, status: other.status === 'ready' ? 'ready' : 'pending' };
      }
      try {
        if ((await options.enqueue({ id, token, deadline })) === null) throw new Error('queue');
      } catch {
        await save({ ...session, status: 'failed', code: 'source_unavailable' });
        throw new SearchStoreError('busy');
      }
      return { id, status: 'pending' };
    },
    async read(owner, id) {
      check();
      let session = await get(id);
      if (!session)
        throw new SearchStoreError(
          (await redis.get(basketKey(`owner:${id}`))) === owner ? 'expired' : 'not_found',
        );
      if (session.owner !== owner) throw new SearchStoreError('not_found');
      if (session.status === 'pending' && now() >= session.deadline) {
        const terminal = partial(session);
        if (await save(terminal)) session = terminal;
        else {
          session = await get(id);
          if (!session) throw new SearchStoreError('expired');
        }
      }
      return session;
    },
    async run(job, signal) {
      const started = now();
      const task = AbortSignal.any([
        signal,
        AbortSignal.timeout(Math.max(1, job.deadline - now())),
      ]);
      let session: BasketSession | null = null;
      let claimed = false;
      try {
        check();
        while (!task.aborted && now() < job.deadline) {
          const claim = Number(
            await abortable(
              redis.eval(
                CLAIM,
                2,
                basketKey(`session:${job.id}`),
                basketKey('worker'),
                job.token,
                now(),
                Math.max(1, job.deadline - now()),
              ),
              task,
            ),
          );
          if (claim < 0) return;
          if (claim === 1) {
            claimed = true;
            break;
          }
          await pause(100, undefined, { signal: task });
        }
        if (!claimed) return;
        session = await get(job.id);
        if (
          !session ||
          session.deadline !== job.deadline ||
          session.token !== job.token ||
          session.status !== 'pending'
        )
          return;
        const basket = await withBasketSourceSlot(
          redis,
          task,
          (limited) => (options.resolveBasket ?? resolveBasket)(session?.url ?? '', limited),
          now,
        );
        const version = await abortable(options.catalogVersion(), task);
        session = {
          ...session,
          basket,
          version,
          ranking_version: options.rankingVersion,
          phase: 'matching',
          total: basket.items.length,
        };
        if (!(await save(session))) return;
        const active = session;
        const items = await matchBasket(basket, {
          signal: task,
          resolve: (id, limited) => cache.resolve(id, limited),
          rank: (source, limited) => cache.rank(source, version, limited),
          progress: async (items) => {
            active.items = [...items];
            active.completed = items.length;
            if (!(await save(active))) throw new SearchStoreError('expired');
          },
        });
        session = { ...active, items, status: 'ready', completed: items.length };
        await save(session);
      } catch (error) {
        if (session && claimed) {
          session = session.basket
            ? partial(session)
            : {
                ...session,
                status: 'failed',
                code: error instanceof BasketError ? error.code : 'source_unavailable',
              };
          await save(session);
        }
      } finally {
        if (claimed) await redis.eval(DELETE_IF, 1, basketKey('worker'), job.token);
        if (session && claimed)
          options.observe?.({
            outcome: session.status,
            elapsed_ms: now() - started,
            total: session.total ?? 0,
            matched: session.items?.filter((row) => row.selected).length ?? 0,
          });
      }
    },
  };
  return store;
}
