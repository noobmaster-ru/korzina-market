import type { Database } from '@tema/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from '../auth.ts';
import { ApiError } from '../errors.ts';
import type { Valkey } from '../valkey.ts';
import { requestSettings } from './settings.ts';

// Технический rate limit по users.id (§6.4): общий — 120 запросов в минуту, поиск — ещё и
// отдельно 30 в минуту. Значения — `app_settings` (правятся в админке без релиза).
// Счётчики — в Valkey, общие для всех процессов API: фиксированное окно в минуту, ключ окна
// живёт 60 с. Без новых зависимостей (@fastify/rate-limit не нужен ради двух счётчиков).

/** `api` — все запросы каталога пользователя, `search` — только поиск. */
export type RateLimitScope = 'api' | 'search';

const WINDOW_MS = 60_000;
const KEY_PREFIX = 'ratelimit:';

export interface RateLimitDeps {
  readonly db: Database;
  readonly valkey: Valkey;
  readonly now: () => Date;
}

/** Ключ счётчика (экспорт — для тестов). */
export function rateLimitKey(scope: RateLimitScope, userId: string, window: number): string {
  return `${KEY_PREFIX}${scope}:${userId}:${window}`;
}

/**
 * Хук `onRequest` после Bearer-сессии и до проверки доступа: ответы 402 тоже считаются,
 * иначе без доступа можно было бы бесплатно нагружать API. Превышение — 429 `rate_limited`
 * с `Retry-After` до конца окна.
 */
export function createRateLimitHook(deps: RateLimitDeps, scopes: readonly RateLimitScope[]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const user = requireUser(request);
    const settings = await requestSettings(deps.db, request);
    const nowMs = deps.now().getTime();
    const window = Math.floor(nowMs / WINDOW_MS);

    let counts: number[];
    try {
      const transaction = deps.valkey.multi();
      for (const scope of scopes) {
        const key = rateLimitKey(scope, user.id, window);
        transaction.incr(key).expire(key, WINDOW_MS / 1000);
      }
      const results = (await transaction.exec()) ?? [];
      // Ответы идут парами: INCR, EXPIRE.
      counts = scopes.map((_, index) => Number(results[index * 2]?.[1] ?? 0));
    } catch (err) {
      // Лимит — защита, а не доступ: при сбое Valkey запрос пропускаем (сессии всё равно в нём).
      request.log.warn({ err }, 'rate limit: счётчик недоступен');
      return;
    }

    for (const [index, scope] of scopes.entries()) {
      const limit = scope === 'search' ? settings.searchRateLimitPerMin : settings.rateLimitPerMin;
      if ((counts[index] ?? 0) > limit) {
        const retryAfter = Math.ceil(((window + 1) * WINDOW_MS - nowMs) / 1000);
        reply.header('retry-after', String(retryAfter));
        throw new ApiError('rate_limited', `Лимит ${scope}: ${limit} запросов в минуту`);
      }
    }
  };
}
