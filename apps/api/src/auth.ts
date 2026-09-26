import { parseAuthorization, type RouteContract, type RouteSchema } from '@tema/contracts';
import type { Platform } from '@tema/platform';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.ts';
import type { SessionStore } from './sessions.ts';

/** Пользователь запроса с `auth: 'session'`. */
export interface AuthUser {
  readonly id: string;
  readonly platform: Platform;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Заполняется Bearer-хуком; на маршрутах без сессии — `null`. */
    user: AuthUser | null;
  }
}

type RouteHook = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

/**
 * `Authorization: Bearer <token>` → сессия из Valkey с продлением TTL → `request.user` (§6.1 п. 3).
 * Любой отказ — 401 `unauthorized`: клиент молча повторяет bootstrap с текущей initData.
 */
export function createSessionHook(sessions: SessionStore): RouteHook {
  return async (request) => {
    const authorization = parseAuthorization(request.headers.authorization);
    if (authorization?.scheme !== 'bearer') {
      throw new ApiError('unauthorized', 'Нужен заголовок Authorization: Bearer <token>');
    }
    const session = await sessions.touch(authorization.token);
    if (session === null) {
      throw new ApiError('unauthorized', 'Сессия не найдена или истекла');
    }
    request.user = { id: session.userId, platform: session.platform };
  };
}

/** Пользователь в обработчике маршрута с `auth: 'session'`. */
export function requireUser(request: FastifyRequest): AuthUser {
  if (request.user === null) {
    throw new ApiError('unauthorized', 'Маршрут без сессии');
  }
  return request.user;
}

/**
 * Опции маршрута Fastify из контракта: метод, полный путь (`/api/…`, Caddy префикс не срезает,
 * §4), zod-схемы и аутентификация по полю `auth`. Маршрут `init_data` (bootstrap) проверяет
 * заголовок сам, `none` — публичный.
 */
export function routeFromContract<S extends RouteSchema>(
  contract: RouteContract<S>,
  sessionHook: RouteHook,
) {
  if (contract.requiresAccess) {
    // Проверка доступа и ответ 402 появятся вместе с доступом (этапы 1.4 и 4.3). До этого
    // платный маршрут отдал бы данные всем — поэтому не регистрируем (правило paywall 1, §6.2).
    throw new Error(`${contract.method} ${contract.path}: проверка доступа ещё не реализована`);
  }
  return {
    method: contract.method,
    url: contract.path,
    schema: contract.schema,
    onRequest: contract.auth === 'session' ? [sessionHook] : [],
  };
}
