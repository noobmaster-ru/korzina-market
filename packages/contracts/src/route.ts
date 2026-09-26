import type { z } from 'zod';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Как аутентифицирован запрос (§6.1, колонка «Доступ» в §6.2):
 * - `init_data` — `Authorization: tma <initDataRaw>`, только bootstrap;
 * - `session` — `Authorization: Bearer <token>`;
 * - `none` — публичный (health, `/pay`, вебхуки с IP allowlist).
 * Роли админки (`/admin/v1/*`) добавятся на этапе 1.6.
 */
export type RouteAuth = 'init_data' | 'session' | 'none';

/**
 * Части запроса и ответы по статусам. Имена полей — как у схемы маршрута Fastify, чтобы
 * передавать `schema` в `fastify-type-provider-zod` без переупаковки.
 * Заголовок `Authorization` сюда не кладём: провал валидации даёт 400, а клиенту нужен 401
 * (§6.1 п. 3). Его проверяет auth-хук по полю `auth`.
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
  readonly schema: S;
}

/** Заголовок для ответов маршрутов с `requiresAccess` (§6.2, правило paywall 3). */
export const ACCESS_CACHE_CONTROL = 'private, no-store';

/**
 * Объявление маршрута с проверками, которые иначе всплыли бы только в контрактном
 * тесте paywall (§18.8): доступ бывает только у авторизованной сессии, и такой маршрут
 * обязан описать ответ 402.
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
  return Object.freeze(route);
}
