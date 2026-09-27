import { z } from 'zod';
import { okResponseSchema } from '../common.ts';
import { errorResponseSchema } from '../errors.ts';
import { adminRoleSchema, defineRoute } from '../route.ts';
import { adminErrorResponses, CATALOG_ROLES } from './common.ts';

// Вход в админку (§11): email + пароль (argon2) + TOTP. Сессия — на стороне API (Valkey).
//
// Транспорт сессии — cookie `ADMIN_SESSION_COOKIE` (HttpOnly; Secure; SameSite=Strict;
// Path=/api/admin), в тело ответа токен не входит: скрипт страницы (XSS) его не прочитает.
// Админка и её API — один origin `admin.<domain>`: Caddy сайта admin отдаёт SPA и проксирует
// `/api/admin/*` в api. На `app.<domain>` путь `/api/admin/*` закрыт (решение этапа 1 —
// инфраструктура делается агентом админки). SameSite=Strict закрывает CSRF с чужих сайтов.

/** Имя cookie сессии админки. */
export const ADMIN_SESSION_COOKIE = 'tema_admin';

export const adminMeSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: adminRoleSchema,
});
export type AdminMe = z.infer<typeof adminMeSchema>;

export const adminLoginBodySchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
  /** Код из приложения-аутентификатора: 6 цифр (RFC 6238, шаг 30 с). */
  totp: z.string().regex(/^\d{6}$/),
});

export const adminSessionResponseSchema = z.object({ admin: adminMeSchema });
export type AdminSessionResponse = z.infer<typeof adminSessionResponseSchema>;

/**
 * Любая ошибка входа — 401 `invalid_credentials`, без уточнения, что не так. Перебор
 * ограничивается rate limit (429). Успешный и неуспешный вход пишутся в `audit_log`.
 */
export const adminLoginRoute = defineRoute({
  method: 'POST',
  path: '/api/admin/v1/auth/login',
  auth: 'none',
  requiresAccess: false,
  schema: {
    body: adminLoginBodySchema,
    response: {
      200: adminSessionResponseSchema,
      400: errorResponseSchema,
      401: errorResponseSchema,
      429: errorResponseSchema,
      500: errorResponseSchema,
    },
  },
});

export const adminLogoutRoute = defineRoute({
  method: 'POST',
  path: '/api/admin/v1/auth/logout',
  auth: 'admin',
  adminRoles: CATALOG_ROLES,
  requiresAccess: false,
  schema: { response: { 200: okResponseSchema, ...adminErrorResponses } },
});

/** Текущий админ — для `authProvider.check/getIdentity/getPermissions` Refine. */
export const adminMeRoute = defineRoute({
  method: 'GET',
  path: '/api/admin/v1/auth/me',
  auth: 'admin',
  adminRoles: CATALOG_ROLES,
  requiresAccess: false,
  schema: { response: { 200: adminSessionResponseSchema, ...adminErrorResponses } },
});
