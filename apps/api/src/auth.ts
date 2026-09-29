import { parseAuthorization, type RouteContract, type RouteSchema } from '@tema/contracts';
import type { Platform } from '@tema/platform';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.ts';
import type { SessionStore } from './sessions.ts';

/** Пользователь запроса с `auth: 'session'`. */
export interface AuthUser {
  readonly id: string;
  readonly platform: Platform;
  /** sha256 launch-данных сессии (§8.3 п. 1: согласия); `null` — сессия старше этапа 5.2. */
  readonly launchDataHash: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Заполняется Bearer-хуком; на маршрутах без сессии — `null`. */
    user: AuthUser | null;
  }
}

export type RouteHook = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

/** Хуки аутентификации и доступа, из которых собирается маршрут по контракту. */
export interface RouteHooks {
  /** Bearer-сессия Mini App (`auth: 'session'`). */
  readonly session: RouteHook;
  /** Проверка доступа и 402 (`requiresAccess`, §6.2): `createAccessHook` из access.ts. */
  readonly access?: RouteHook;
}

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
    request.user = {
      id: session.userId,
      platform: session.platform,
      launchDataHash: session.launchDataHash,
    };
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
 * заголовок сам, `none` — публичный. `requiresAccess` — после сессии хук доступа (402).
 * Маршруты админки (`auth: 'admin'`) здесь не собираются: у них своя сессия и роли (§11),
 * их регистрирует src/admin/routes.ts.
 */
export function routeFromContract<S extends RouteSchema>(
  contract: RouteContract<S>,
  hooks: RouteHooks,
) {
  const name = `${contract.method} ${contract.path}`;
  if (contract.auth === 'admin') {
    // Без хука админки маршрут был бы публичным.
    throw new Error(`${name}: маршрут админки собирается в src/admin/routes.ts, не здесь`);
  }
  if (contract.requiresAccess && hooks.access === undefined) {
    // Без проверки доступа платный маршрут отдал бы данные всем (правило paywall 1, §6.2).
    throw new Error(`${name}: requiresAccess без хука проверки доступа`);
  }
  const onRequest: RouteHook[] = [];
  if (contract.auth === 'session') onRequest.push(hooks.session);
  if (contract.requiresAccess && hooks.access !== undefined) onRequest.push(hooks.access);
  return {
    method: contract.method,
    url: contract.path,
    schema: contract.schema,
    onRequest,
  };
}
