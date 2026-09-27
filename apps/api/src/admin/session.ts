import { createHash, randomBytes } from 'node:crypto';
import { ADMIN_SESSION_COOKIE } from '@tema/contracts';
import { z } from 'zod';
import type { Valkey } from '../valkey.ts';

// Сессия админки (PLAN §11): opaque-токен в httpOnly-cookie `tema_admin`, запись в Valkey под
// sha256 токена — из дампа Valkey не взять готовую cookie. Cookie: HttpOnly (скрипт страницы
// её не видит), Secure, SameSite=Strict (не уходит с запросами с чужих сайтов — основа защиты
// от CSRF), Path=/api/admin (не уходит в SPA и в API Mini App). Админка — свой origin
// admin.<domain> (§4), поэтому Domain не задаём: cookie только этого хоста.
//
// Срок: скользящий TTL простоя (каждый запрос продлевает) и абсолютный срок от входа.
// В сессии только id админа: роль и `is_active` читаются из БД на каждом запросе, так что
// выключенный админ теряет доступ сразу, а смена роли действует без перелогина.

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const KEY_PREFIX = 'admin:session:';
export const ADMIN_COOKIE_PATH = '/api/admin';

export function adminSessionKey(token: string): string {
  return `${KEY_PREFIX}${createHash('sha256').update(token).digest('base64url')}`;
}

const storedSchema = z.object({ aid: z.uuid(), iat: z.number().int() });

export interface AdminSession {
  readonly adminId: string;
  readonly createdAt: Date;
}

export interface AdminSessionStore {
  create(adminId: string): Promise<{ readonly token: string }>;
  /** Сессия по токену с продлением TTL; `null` — нет, истекла или вышел абсолютный срок. */
  touch(token: string): Promise<AdminSession | null>;
  destroy(token: string): Promise<void>;
  /**
   * Завершить все сессии админа (сброс пароля и TOTP в CLI). SCAN по ключам сессий: их единицы,
   * это не горячий путь. Возвращает число завершённых сессий.
   */
  destroyAllFor(adminId: string): Promise<number>;
}

export interface AdminSessionStoreOptions {
  readonly valkey: Valkey;
  readonly idleTtlSeconds: number;
  readonly maxAgeSeconds: number;
  readonly now: () => Date;
}

export function createAdminSessionStore(options: AdminSessionStoreOptions): AdminSessionStore {
  const { valkey, idleTtlSeconds, maxAgeSeconds, now } = options;
  return {
    async create(adminId) {
      const token = randomBytes(TOKEN_BYTES).toString('base64url');
      const value = JSON.stringify({ aid: adminId, iat: now().getTime() });
      await valkey.set(adminSessionKey(token), value, 'EX', idleTtlSeconds);
      return { token };
    },

    async touch(token) {
      if (!TOKEN_PATTERN.test(token)) return null;
      const key = adminSessionKey(token);
      const raw = await valkey.getex(key, 'EX', idleTtlSeconds);
      if (raw === null) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      const result = storedSchema.safeParse(parsed);
      if (!result.success || now().getTime() - result.data.iat >= maxAgeSeconds * 1000) {
        await valkey.del(key);
        return null;
      }
      return { adminId: result.data.aid, createdAt: new Date(result.data.iat) };
    },

    async destroy(token) {
      if (!TOKEN_PATTERN.test(token)) return;
      await valkey.del(adminSessionKey(token));
    },

    async destroyAllFor(adminId) {
      // SCAN не добавляет keyPrefix клиента к шаблону и возвращает ключи с префиксом, а GET и
      // DEL добавляют его сами — поэтому префикс снимаем.
      const prefix = valkey.options.keyPrefix ?? '';
      let removed = 0;
      let cursor = '0';
      do {
        const [next, keys] = await valkey.scan(
          cursor,
          'MATCH',
          `${prefix}${KEY_PREFIX}*`,
          'COUNT',
          500,
        );
        for (const fullKey of keys) {
          const key = fullKey.slice(prefix.length);
          const raw = await valkey.get(key);
          if (raw === null) continue;
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = null;
          }
          const result = storedSchema.safeParse(parsed);
          if (result.success && result.data.aid === adminId) removed += await valkey.del(key);
        }
        cursor = next;
      } while (cursor !== '0');
      return removed;
    },
  };
}

/** Значение cookie сессии из заголовка `Cookie`; `null` — нет. */
export function readSessionCookie(header: string | undefined): string | null {
  if (header === undefined) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== ADMIN_SESSION_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return value === '' ? null : value;
  }
  return null;
}

const COOKIE_ATTRIBUTES = `Path=${ADMIN_COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict`;

/** `Set-Cookie` новой сессии: живёт не дольше абсолютного срока сессии. */
export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${ADMIN_SESSION_COOKIE}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${maxAgeSeconds}`;
}

/** `Set-Cookie`, удаляющий cookie сессии (выход, истёкшая сессия). */
export function clearSessionCookie(): string {
  return `${ADMIN_SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`;
}
