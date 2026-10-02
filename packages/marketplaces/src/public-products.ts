import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import type { Redis } from 'iovalkey';
import { abortable } from './basket-matching.ts';
import { PARSER_VERSION, type SourceProduct } from './extract.ts';
import { resolveProduct } from './index.ts';
import {
  type Metadata,
  type Ranked,
  SEARCH_TTL,
  type SearchConfig,
  storeKey,
  TASK_MS,
} from './service.ts';
import { inputUrl, MarketplaceError, productLink } from './url.ts';

export function publicProductKey(raw: string): string {
  const link = productLink(inputUrl(raw));
  return createHash('sha256').update(`${PARSER_VERSION}:${link.key}`).digest('hex');
}
const RELEASE =
  "if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('DEL',KEYS[1]); redis.call('ZREM',KEYS[2],ARGV[2]); return 1 end return 0";
const SAVE =
  "if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) end return 0";
const ACQUIRE = `redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',ARGV[1]); if redis.call('ZCARD',KEYS[1])>=2 or redis.call('EXISTS',KEYS[2])==1 then return 0 end; redis.call('SET',KEYS[2],ARGV[3],'PX',20000); redis.call('ZADD',KEYS[1],ARGV[2],ARGV[3]); return 1`;

// Запрос состава тоже занимает прежний WB slot, но не попадает в общий кэш карточек.
export async function withBasketSourceSlot<T>(
  redis: Redis,
  signal: AbortSignal,
  load: (signal: AbortSignal) => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const token = randomUUID();
  const deadline = now() + TASK_MS;
  const limited = AbortSignal.any([signal, AbortSignal.timeout(TASK_MS)]);
  const domain = storeKey('domain:wildberries');
  const slots = storeKey('downloads');
  let acquired = false;
  try {
    while (!limited.aborted && now() < deadline) {
      if ((await abortable(redis.zcount(storeKey('pending'), now(), '+inf'), limited)) === 0)
        acquired =
          Number(
            await abortable(redis.eval(ACQUIRE, 2, slots, domain, now(), deadline, token), limited),
          ) === 1;
      if (acquired) break;
      await pause(100, undefined, { signal: limited });
    }
    if (!acquired || limited.aborted) throw new MarketplaceError('source_unavailable');
    return await abortable(load(limited), limited);
  } finally {
    if (acquired) await redis.eval(RELEASE, 2, domain, slots, token, token);
  }
}

// Общие ключи с одиночным поиском: корзина не создаёт N POST/сессий и не обходит semaphore.
export function createPublicProductCache(options: {
  redis: Redis;
  config: SearchConfig;
  rankingVersion: string;
  rank(product: SourceProduct): Promise<Ranked[]>;
  resolve?: (raw: string, signal: AbortSignal) => Promise<SourceProduct>;
  now?: () => number;
}) {
  const { redis, config } = options;
  const now = options.now ?? Date.now;
  const check = () => {
    if (!config.enabled || !config.sources.includes('wildberries'))
      throw new MarketplaceError('source_unavailable');
  };
  return {
    async resolve(productId: string, signal: AbortSignal): Promise<SourceProduct> {
      check();
      const raw = `https://www.wildberries.ru/catalog/${productId}/detail.aspx`;
      const key = publicProductKey(raw);
      const meta = storeKey(`metadata:${key}`);
      const lease = storeKey(`lease:${key}`);
      const domain = storeKey('domain:wildberries');
      const slots = storeKey('downloads');
      const token = randomUUID();
      const deadline = now() + TASK_MS;
      const loadSignal = AbortSignal.any([signal, AbortSignal.timeout(TASK_MS)]);
      let claimed = false;
      let acquired = false;
      let fetching = false;
      const valid = (product: SourceProduct) =>
        product.marketplace === 'wildberries' &&
        product.product_id === productId &&
        product.canonical_url === raw &&
        typeof product.title === 'string' &&
        !!product.title.trim();
      try {
        while (!loadSignal.aborted && now() < deadline) {
          const cached = await abortable(redis.get(meta), loadSignal);
          if (cached) {
            const value = JSON.parse(cached) as Metadata;
            if ('code' in value) throw new MarketplaceError(value.code);
            if (!valid(value.product)) throw new MarketplaceError('source_unavailable');
            return value.product;
          }
          claimed =
            (await abortable(redis.set(lease, token, 'PX', TASK_MS, 'NX'), loadSignal)) === 'OK';
          if (claimed) break;
          await pause(100, undefined, { signal: loadSignal });
        }
        if (!claimed || loadSignal.aborted) throw new MarketplaceError('source_unavailable');
        while (!loadSignal.aborted && now() < deadline) {
          // Сначала обслужить ожидающие одиночные задачи: длинная корзина не захватывает WB.
          const singles = await abortable(
            redis.zcount(storeKey('pending'), now(), '+inf'),
            loadSignal,
          );
          if (singles === 0)
            acquired =
              Number(
                await abortable(
                  redis.eval(ACQUIRE, 2, slots, domain, now(), deadline, token),
                  loadSignal,
                ),
              ) === 1;
          if (acquired) break;
          await pause(100, undefined, { signal: loadSignal });
        }
        if (!acquired || loadSignal.aborted || (await redis.get(lease)) !== token)
          throw new MarketplaceError('source_unavailable');
        fetching = true;
        const product = await abortable(
          (options.resolve ?? resolveProduct)(raw, loadSignal),
          loadSignal,
        );
        if (!valid(product) || loadSignal.aborted) throw new MarketplaceError('source_unavailable');
        const saved = await redis.eval(
          SAVE,
          2,
          lease,
          meta,
          token,
          JSON.stringify({ product }),
          86400,
        );
        if (!saved) throw new MarketplaceError('source_unavailable');
        return product;
      } catch (error) {
        // Ожидание slots/отмена корзины не создают отрицательный кэш для обычного поиска.
        if (fetching && !loadSignal.aborted)
          await redis.eval(
            SAVE,
            2,
            lease,
            meta,
            token,
            JSON.stringify({
              code: error instanceof MarketplaceError ? error.code : 'source_unavailable',
            }),
            120,
          );
        throw error;
      } finally {
        if (acquired) await redis.eval(RELEASE, 2, domain, slots, token, token);
        if (claimed) await redis.eval(RELEASE, 2, lease, storeKey('pending'), token, key);
        // Дать уже ожидающему одиночному worker возможность получить освобождённый slot.
        if (acquired && !signal.aborted) await pause(100);
      }
    },
    async rank(product: SourceProduct, version: number, signal: AbortSignal): Promise<Ranked[]> {
      check();
      const key = publicProductKey(product.canonical_url);
      const cache = storeKey(`ranking:${options.rankingVersion}:${version}:${key}`);
      const cached = await abortable(redis.get(cache), signal);
      if (cached) return JSON.parse(cached) as Ranked[];
      const ranked = await abortable(options.rank(product), signal);
      if (signal.aborted) throw new MarketplaceError('source_unavailable');
      // Полный ranking для одиночной пагинации; только интерфейс корзины берёт первые 5.
      await redis.set(cache, JSON.stringify(ranked), 'EX', SEARCH_TTL);
      return ranked;
    },
  };
}
