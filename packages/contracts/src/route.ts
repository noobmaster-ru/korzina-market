import { z } from 'zod';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Как аутентифицирован запрос (§6.1, колонка «Доступ» в §6.2, §11):
 * - `init_data` — `Authorization: tma <initDataRaw>`, только bootstrap;
 * - `session` — `Authorization: Bearer <token>` пользователя Mini App;
 * - `admin` — сессия админки (§11) с ролью из `adminRoles`; только пути `/api/admin/…`;
 * - `none` — публичный (health, вход в админку, `/pay`, вебхуки с IP allowlist).
 */
export type RouteAuth = 'init_data' | 'session' | 'admin' | 'none';

/** Роли админки (§11): `ADMIN_ROLES` в @tema/db. */
export const adminRoleSchema = z.enum(['admin', 'moderator']);
export type AdminRoleName = z.infer<typeof adminRoleSchema>;

/**
 * Части запроса и ответы по статусам. Имена полей — как у схемы маршрута Fastify, чтобы
 * передавать `schema` в `fastify-type-provider-zod` без переупаковки.
 * Заголовок `Authorization` сюда не кладём: провал валидации даёт 400, а клиенту нужен 401
 * (§6.1 п. 3). Его проверяет auth-хук по полю `auth`.
 *
 * Ответы сериализуются через `safeEncode` (fastify-type-provider-zod 7): в схемах ответов
 * не должно быть transform/preprocess — только в querystring/params/body.
 */
export interface RouteSchema {
  readonly querystring?: z.ZodType;
  readonly params?: z.ZodType;
  readonly body?: z.ZodType;
  readonly response: { readonly [status: number]: z.ZodType };
}

export interface RouteContract<S extends RouteSchema = RouteSchema> {
  readonly method: HttpMethod;
  /** Полный путь, как его видит клиент на `app.<domain>` (§4: один origin, `/api/*`). */
  readonly path: `/api/${string}`;
  readonly auth: RouteAuth;
  /**
   * Нужен ли активный доступ (подписка или триал). Без доступа — 402 с данными шторки оплаты.
   * Такие ответы отдаются с `Cache-Control: private, no-store` и не попадают в persist
   * Query (§6.2, правила paywall 1–3, 5).
   */
  readonly requiresAccess: boolean;
  /** Для `auth: 'admin'`: каким ролям разрешён маршрут (§11). Для остальных — не задаётся. */
  readonly adminRoles?: readonly AdminRoleName[];
  readonly schema: S;
}

/** Заголовок для ответов маршрутов с `requiresAccess` (§6.2, правило paywall 3). */
export const ACCESS_CACHE_CONTROL = 'private, no-store';

/** Префикс admin API (§6.2 `/admin/v1/*`, §11) на том же `/api`. */
export const ADMIN_PATH_PREFIX = '/api/admin/';

/**
 * Объявление маршрута с проверками, которые иначе всплыли бы только в контрактном
 * тесте paywall (§18.8) или в ревью безопасности:
 * - доступ бывает только у сессии Mini App, и такой маршрут обязан описать ответ 402;
 * - маршрут админки лежит под `/api/admin/`, требует роль, а под `/api/admin/` публичным
 *   может быть только вход.
 */
export function defineRoute<const S extends RouteSchema>(
  route: RouteContract<S>,
): RouteContract<S> {
  const name = `${route.method} ${route.path}`;
  if (!route.path.startsWith('/api/')) {
    throw new Error(`${name}: путь должен начинаться с /api/`);
  }
  if (route.requiresAccess) {
    if (route.auth !== 'session') {
      throw new Error(`${name}: requiresAccess требует auth: 'session'`);
    }
    if (!(402 in route.schema.response)) {
      throw new Error(`${name}: requiresAccess требует схему ответа 402`);
    }
  }
  const isAdminPath = route.path.startsWith(ADMIN_PATH_PREFIX);
  if (route.auth === 'admin') {
    if (!isAdminPath) {
      throw new Error(`${name}: auth: 'admin' только для путей ${ADMIN_PATH_PREFIX}…`);
    }
    if (route.adminRoles === undefined || route.adminRoles.length === 0) {
      throw new Error(`${name}: auth: 'admin' требует непустой adminRoles`);
    }
  } else {
    if (route.adminRoles !== undefined) {
      throw new Error(`${name}: adminRoles задаётся только для auth: 'admin'`);
    }
    if (isAdminPath && route.auth !== 'none') {
      throw new Error(`${name}: под ${ADMIN_PATH_PREFIX} допустимы только auth 'admin' и 'none'`);
    }
  }
  return Object.freeze(route);
}
