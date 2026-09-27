import type { Database } from '@tema/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from '../auth.ts';
import { ApiError } from '../errors.ts';
import type { Valkey } from '../valkey.ts';
import { requestSettings } from './settings.ts';

// Технический rate limit по users.id (§6.4): общий — 120 запросов в минуту, поиск — ещё и
// отдельно 30 в минуту. Значения — `app_settings` (правятся в админке без релиза).
// Bootstrap (§6.1) — свой счётчик по проверенной личности платформы (см. `consumeRateLimit`
// в src/routes/bootstrap.ts): сессии там ещё нет, а личность 1:1 соответствует users.id.
// Счётчики — в Valkey, общие для всех процессов API: фиксированное окно в минуту, ключ окна
// живёт 60 с. Без новых зависимостей (@fastify/rate-limit не нужен ради трёх счётчиков).

/** `api` — все запросы каталога пользователя, `search` — только поиск, `bootstrap` — старт. */
export type RateLimitScope = 'api' | 'search' | 'bootstrap';

const WINDOW_MS = 60_000;
const KEY_PREFIX = 'ratelimit:';

export interface RateLimitDeps {
  readonly db: Database;
  readonly valkey: Valkey;
  readonly now: () => Date;
}

/** Ключ счётчика (экспорт — для тестов). `subject` — users.id или личность платформы. */
export function rateLimitKey(scope: RateLimitScope, subject: string, window: number): string {
  return `${KEY_PREFIX}${scope}:${subject}:${window}`;
}

export interface RateLimitCounter {
  readonly scope: RateLimitScope;
  readonly subject: string;
  /** Запросов в минуту; следующий — 429. */
  readonly limit: number;
}

/**
 * Засчитать запрос во все счётчики `counters` (одна транзакция Valkey). Превышение любого —
 * 429 `rate_limited` с `Retry-After` до конца окна. Сбой Valkey — запрос пропускаем: лимит —
 * защита, а не доступ.
 */
export async function consumeRateLimit(
  valkey: Valkey,
  request: FastifyRequest,
  reply: FastifyReply,
  counters: readonly RateLimitCounter[],
  now: Date,
): Promise<void> {
  const nowMs = now.getTime();
  const window = Math.floor(nowMs / WINDOW_MS);

  let counts: number[];
  try {
    const transaction = valkey.multi();
    for (const counter of counters) {
      const key = rateLimitKey(counter.scope, counter.subject, window);
      transaction.incr(key).expire(key, WINDOW_MS / 1000);
    }
    const results = (await transaction.exec()) ?? [];
    // Ответы идут парами: INCR, EXPIRE.
    counts = counters.map((_, index) => Number(results[index * 2]?.[1] ?? 0));
  } catch (err) {
    request.log.warn({ err }, 'rate limit: счётчик недоступен');
    return;
  }

  for (const [index, counter] of counters.entries()) {
    if ((counts[index] ?? 0) > counter.limit) {
      const retryAfter = Math.ceil(((window + 1) * WINDOW_MS - nowMs) / 1000);
      reply.header('retry-after', String(retryAfter));
      throw new ApiError(
        'rate_limited',
        `Лимит ${counter.scope}: ${counter.limit} запросов в минуту`,
      );
    }
  }
}

/**
 * Хук `onRequest` после Bearer-сессии и до проверки доступа: ответы 402 тоже считаются,
 * иначе без доступа можно было бы бесплатно нагружать API. Превышение — 429 `rate_limited`
 * с `Retry-After` до конца окна.
 */
export function createRateLimitHook(
  deps: RateLimitDeps,
  scopes: readonly Exclude<RateLimitScope, 'bootstrap'>[],
) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const user = requireUser(request);
    const settings = await requestSettings(deps.db, request);
    const counters = scopes.map((scope) => ({
      scope,
      subject: user.id,
      limit: scope === 'search' ? settings.searchRateLimitPerMin : settings.rateLimitPerMin,
    }));
    await consumeRateLimit(deps.valkey, request, reply, counters, deps.now());
  };
}
