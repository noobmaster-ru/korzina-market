import { createHash, randomBytes } from 'node:crypto';
import { PLATFORMS, type Platform } from '@tema/platform';
import { z } from 'zod';
import type { Valkey } from './valkey.ts';

// 256 бит энтропии → 43 символа base64url (формат `sessionTokenSchema` из контрактов).
const TOKEN_BYTES = 32;
const KEY_PREFIX = 'session:';

/**
 * Ключ сессии в Valkey — sha256 от токена, а не сам токен: из дампа или AOF Valkey нельзя
 * взять готовый Bearer. Соль не нужна: токен случайный, 256 бит перебором не подобрать.
 */
export function sessionKey(token: string): string {
  return `${KEY_PREFIX}${createHash('sha256').update(token).digest('base64url')}`;
}

// Значение в Valkey. Короткие имена полей: сессий столько же, сколько запусков Mini App за сутки.
const storedSessionSchema = z.object({
  uid: z.uuid(),
  p: z.enum(PLATFORMS),
  iat: z.number().int(),
  // sha256 launch-данных (initData) — в согласиях перед оплатой (§8.3 п. 1). У сессий, открытых
  // до этапа 5.2, его нет.
  ld: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

/** sha256 launch-данных платформы (initData) в hex — для записи согласий (§8.3 п. 1). */
export function launchDataHash(launchData: string): string {
  return createHash('sha256').update(launchData).digest('hex');
}

export interface SessionData {
  readonly userId: string;
  /** Через какую платформу вошёл пользователь (§4.1). */
  readonly platform: Platform;
  readonly createdAt: Date;
  /** sha256 launch-данных, с которыми открыта сессия; `null` — сессия старше этапа 5.2. */
  readonly launchDataHash: string | null;
}

export interface CreatedSession {
  readonly token: string;
  readonly expiresAt: Date;
}

export interface SessionStore {
  /** Новая сессия после проверки initData (§6.1 п. 2). */
  create(data: {
    readonly userId: string;
    readonly platform: Platform;
    /** sha256 launch-данных (`launchDataHash`). */
    readonly launchDataHash: string;
  }): Promise<CreatedSession>;
  /**
   * Сессия по Bearer-токену с продлением TTL (скользящее окно, §6.1). `null` — сессии нет
   * или она истекла: API отвечает 401, клиент молча повторяет bootstrap (§6.1 п. 3).
   */
  touch(token: string): Promise<SessionData | null>;
}

export interface SessionStoreOptions {
  readonly valkey: Valkey;
  readonly ttlSeconds: number;
  readonly now?: () => Date;
}

export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const { valkey, ttlSeconds } = options;
  const now = options.now ?? (() => new Date());

  return {
    async create({ userId, platform, launchDataHash: ld }) {
      const token = randomBytes(TOKEN_BYTES).toString('base64url');
      const issuedAt = now();
      const value = JSON.stringify({ uid: userId, p: platform, iat: issuedAt.getTime(), ld });
      await valkey.set(sessionKey(token), value, 'EX', ttlSeconds);
      return { token, expiresAt: new Date(issuedAt.getTime() + ttlSeconds * 1000) };
    },

    async touch(token) {
      // GETEX: чтение и продление TTL одной атомарной командой, один RTT до Valkey.
      const raw = await valkey.getex(sessionKey(token), 'EX', ttlSeconds);
      if (raw === null) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return null;
      }
      const result = storedSessionSchema.safeParse(parsed);
      if (!result.success) return null;
      return {
        userId: result.data.uid,
        platform: result.data.p,
        createdAt: new Date(result.data.iat),
        launchDataHash: result.data.ld ?? null,
      };
    },
  };
}
