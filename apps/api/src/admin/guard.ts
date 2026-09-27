import { BlockList, isIPv4 } from 'node:net';
import type { AdminRoleName, RouteContract, RouteSchema } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { RouteHook } from '../auth.ts';
import type { CatalogActor } from '../catalog/writer.ts';
import { ApiError } from '../errors.ts';
import { adminErrorHandler } from './errors.ts';
import { type AdminSessionStore, clearSessionCookie, readSessionCookie } from './session.ts';

// Защита маршрутов админки (PLAN §11, §15). Порядок хуков каждого маршрута:
// 1. IP allowlist (опционально, ADMIN_IP_ALLOWLIST) — 403;
// 2. CSRF для небезопасных методов: Origin (или Sec-Fetch-Site) должен быть своим — 403.
//    Основная защита — cookie SameSite=Strict (session.ts), это второй рубеж: запросы с
//    поддоменов того же сайта SameSite не останавливает;
// 3. сессия из cookie → админ из БД (активен) → роль из `contract.adminRoles` — 401/403.

/** Текущий админ запроса. */
export interface AdminIdentity {
  readonly id: string;
  readonly email: string;
  readonly role: AdminRoleName;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Заполняется хуком сессии админки; на остальных маршрутах — `null`. */
    admin: AdminIdentity | null;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** `::ffff:203.0.113.7` → `203.0.113.7`: BlockList не сопоставляет IPv4-mapped с IPv4. */
export function normalizeIp(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  return mapped !== undefined && isIPv4(mapped) ? mapped : ip;
}

function ipAllowlistHook(entries: readonly string[]): RouteHook | null {
  if (entries.length === 0) return null;
  const list = new BlockList();
  for (const entry of entries) {
    const [address = '', prefix] = entry.split('/');
    const type = isIPv4(address) ? 'ipv4' : 'ipv6';
    if (prefix === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(prefix), type);
  }
  return async (request) => {
    const ip = normalizeIp(request.ip);
    if (!list.check(ip, isIPv4(ip) ? 'ipv4' : 'ipv6')) {
      throw new ApiError('forbidden', 'Адрес не входит в IP allowlist админки');
    }
  };
}

/**
 * CSRF: у небезопасного запроса браузер всегда шлёт `Origin` — он должен быть из списка
 * ADMIN_ORIGINS, а без списка — совпадать с Host запроса (админка и её API — один origin,
 * §4). Без `Origin` принимаем только `Sec-Fetch-Site: same-origin`. Запрос без обоих
 * заголовков (не браузер) тоже отклоняется: у админки других клиентов нет.
 */
function csrfHook(origins: readonly string[]): RouteHook {
  const allowed = new Set(origins);
  return async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    if (origin !== undefined) {
      if (allowed.size > 0 ? allowed.has(origin) : sameHost(origin, request.host)) return;
      throw new ApiError('forbidden', 'Запрос с чужого origin');
    }
    if (request.headers['sec-fetch-site'] === 'same-origin') return;
    throw new ApiError('forbidden', 'Нет заголовка Origin');
  };
}

function sameHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export interface AdminGuardDeps {
  readonly db: Database;
  readonly sessions: AdminSessionStore;
  readonly origins: readonly string[];
  readonly ipAllowlist: readonly string[];
}

/** Хук onSend: ответ пропускается как есть, меняются только заголовки. */
type SendHook = (
  request: FastifyRequest,
  reply: FastifyReply,
  payload: unknown,
) => Promise<unknown>;

/**
 * Ответы админки не кэшируются нигде — ни браузером, ни прокси: это данные под сессией, в том
 * числе ошибки 401/403 (§15). Заголовок, поставленный обработчиком, не трогаем.
 */
const noStore: SendHook = async (_request, reply, payload) => {
  if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  return payload;
};

export interface AdminRouteOptions<S extends RouteSchema> {
  readonly method: RouteContract<S>['method'];
  readonly url: RouteContract<S>['path'];
  readonly schema: S;
  readonly onRequest: RouteHook[];
  readonly onSend: SendHook[];
  readonly errorHandler: typeof adminErrorHandler;
}

export interface AdminGuard {
  /** Опции маршрута Fastify по контракту админки: хуки защиты и обработчик ошибок. */
  route<S extends RouteSchema>(contract: RouteContract<S>): AdminRouteOptions<S>;
}

export function createAdminGuard(deps: AdminGuardDeps): AdminGuard {
  const common: RouteHook[] = [];
  const allowlist = ipAllowlistHook(deps.ipAllowlist);
  if (allowlist !== null) common.push(allowlist);
  common.push(csrfHook(deps.origins));

  function sessionHook(roles: readonly AdminRoleName[]): RouteHook {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const token = readSessionCookie(request.headers.cookie);
      const session = token === null ? null : await deps.sessions.touch(token);
      if (session === null) {
        if (token !== null) reply.header('set-cookie', clearSessionCookie());
        throw new ApiError('unauthorized', 'Нет сессии админки или она истекла');
      }
      const admin = await deps.db
        .selectFrom('admin_users')
        .select(['id', 'email', 'role', 'is_active'])
        .where('id', '=', session.adminId)
        .executeTakeFirst();
      if (admin === undefined || !admin.is_active) {
        if (token !== null) await deps.sessions.destroy(token);
        reply.header('set-cookie', clearSessionCookie());
        throw new ApiError('unauthorized', 'Админ выключен');
      }
      request.admin = { id: admin.id, email: admin.email, role: admin.role };
      if (!roles.includes(admin.role)) {
        throw new ApiError('forbidden', 'Роль не допускает это действие');
      }
    };
  }

  return {
    route(contract) {
      const name = `${contract.method} ${contract.path}`;
      if (!contract.path.startsWith('/api/admin/')) {
        throw new Error(`${name}: не маршрут админки`);
      }
      const onRequest = [...common];
      if (contract.auth === 'admin') {
        if (contract.adminRoles === undefined || contract.adminRoles.length === 0) {
          throw new Error(`${name}: маршрут админки без ролей`);
        }
        onRequest.push(sessionHook(contract.adminRoles));
      } else if (contract.auth !== 'none') {
        throw new Error(`${name}: под /api/admin/ только auth 'admin' или 'none'`);
      }
      return {
        method: contract.method,
        url: contract.path,
        schema: contract.schema,
        onRequest,
        onSend: [noStore],
        errorHandler: adminErrorHandler,
      };
    },
  };
}

/** Админ запроса на маршруте с `auth: 'admin'`. */
export function requireAdmin(request: FastifyRequest): AdminIdentity {
  if (request.admin === null) {
    throw new ApiError('unauthorized', 'Маршрут без сессии админки');
  }
  return request.admin;
}

/** Автор правки для CatalogWriter и `audit_log`: админ и IP запроса. */
export function actorOf(request: FastifyRequest): CatalogActor {
  return { adminId: requireAdmin(request).id, ip: normalizeIp(request.ip) };
}
