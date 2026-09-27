import { createHash } from 'node:crypto';
import type { Valkey } from '../valkey.ts';
import type { AdminLoginLimits } from './config.ts';

// Защита входа в админку от перебора (PLAN §11, §15): счётчики попыток в Valkey по email и по
// IP с фиксированным окном. Попытка «занимает» место в обоих счётчиках ДО проверки пароля
// (INCR первым): иначе тысяча параллельных запросов прошла бы проверку лимита раньше, чем
// первый из них увеличит счётчик. Успешный вход обнуляет счётчик email; счётчик IP остаётся
// до конца окна — с одного адреса нельзя чередовать свой верный вход с перебором чужого.
//
// В ключе — sha256 email, а не сам email: адреса в Valkey не хранятся (§13.4).

const KEY_PREFIX = 'admin:login:';

export interface LoginAttempt {
  /** `false` — лимит исчерпан: ответ 429 без проверки пароля. */
  readonly allowed: boolean;
  /** Сколько секунд до конца окна (заголовок Retry-After). */
  readonly retryAfterSeconds: number;
}

export interface LoginLimiter {
  /** Засчитать попытку входа. */
  attempt(email: string, ip: string): Promise<LoginAttempt>;
  /** Верный вход: обнулить счётчик email. */
  succeeded(email: string): Promise<void>;
}

function emailKey(email: string): string {
  return `${KEY_PREFIX}email:${createHash('sha256').update(email).digest('base64url')}`;
}

function ipKey(ip: string): string {
  return `${KEY_PREFIX}ip:${ip}`;
}

export function createLoginLimiter(valkey: Valkey, limits: AdminLoginLimits): LoginLimiter {
  const window = limits.windowSeconds;
  return {
    async attempt(email, ip) {
      const byEmail = emailKey(email);
      const byIp = ipKey(ip);
      // Одна транзакция: счётчики и срок окна (NX — окно не сдвигается новыми попытками).
      const results = await valkey
        .multi()
        .incr(byEmail)
        .expire(byEmail, window, 'NX')
        .incr(byIp)
        .expire(byIp, window, 'NX')
        .ttl(byEmail)
        .ttl(byIp)
        .exec();
      if (results === null) throw new Error('valkey: транзакция счётчиков входа прервана');
      const value = (index: number): number => {
        const [error, result] = results[index] ?? [new Error('нет ответа'), null];
        if (error) throw error;
        return Number(result);
      };
      const emailCount = value(0);
      const ipCount = value(2);
      const emailBlocked = emailCount > limits.maxAttemptsPerEmail;
      const ipBlocked = ipCount > limits.maxAttemptsPerIp;
      const ttl = Math.max(emailBlocked ? value(4) : 0, ipBlocked ? value(5) : 0, 1);
      return { allowed: !emailBlocked && !ipBlocked, retryAfterSeconds: ttl };
    },

    async succeeded(email) {
      await valkey.del(emailKey(email));
    },
  };
}
