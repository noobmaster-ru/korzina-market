import { createHash } from 'node:crypto';
import type { Valkey } from '../valkey.ts';
import type { AdminLoginLimits } from './config.ts';

// Защита входа в админку от перебора (PLAN §11, §15): счётчики в Valkey с фиксированным окном.
//
// Жёсткие лимиты (429 без проверки пароля) — по паре (email, IP) и по IP. Попытка «занимает»
// место в обоих счётчиках ДО проверки пароля (INCR первым): иначе тысяча параллельных запросов
// прошла бы проверку лимита раньше, чем первый из них увеличит счётчик. Верный вход обнуляет
// счётчик пары; счётчик IP остаётся до конца окна — с одного адреса нельзя чередовать свой
// верный вход с перебором чужого.
//
// Глобального жёсткого лимита по email нет: он срабатывал до проверки пароля, и посторонний,
// зная только email, держал бы админа без входа сколько угодно — 5 запросов раз в 15 минут
// (ревью безопасности этапа 1). От распределённого перебора защищает обязательный TOTP, а
// неудачи по email только считаются: на пороге — запись в журнал и предупреждение в лог для
// алерта (§13.4), вход не блокируется.
//
// В ключах — sha256, а не email: адреса в Valkey не хранятся (§13.4).

const KEY_PREFIX = 'admin:login:';

export interface LoginAttempt {
  /** `false` — лимит исчерпан: ответ 429 без проверки пароля. */
  readonly allowed: boolean;
  /** Сколько секунд до конца окна (заголовок Retry-After). */
  readonly retryAfterSeconds: number;
}

export interface LoginLimiter {
  /** Засчитать попытку входа с адреса `ip`. */
  attempt(email: string, ip: string): Promise<LoginAttempt>;
  /**
   * Засчитать неудачу по email с любого адреса. `true` — неудач за окно ровно столько, сколько
   * порог журнала (`alertFailuresPerEmail`): вызывающий пишет журнал один раз за окно.
   */
  failed(email: string): Promise<boolean>;
  /** Верный вход: обнулить счётчик пары (email, IP). */
  succeeded(email: string, ip: string): Promise<void>;
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

function pairKey(email: string, ip: string): string {
  return `${KEY_PREFIX}pair:${digest(`${email}\n${ip}`)}`;
}

function ipKey(ip: string): string {
  return `${KEY_PREFIX}ip:${ip}`;
}

function failuresKey(email: string): string {
  return `${KEY_PREFIX}email-failures:${digest(email)}`;
}

export function createLoginLimiter(valkey: Valkey, limits: AdminLoginLimits): LoginLimiter {
  const window = limits.windowSeconds;
  return {
    async attempt(email, ip) {
      const byPair = pairKey(email, ip);
      const byIp = ipKey(ip);
      // Одна транзакция: счётчики и срок окна (NX — окно не сдвигается новыми попытками).
      const results = await valkey
        .multi()
        .incr(byPair)
        .expire(byPair, window, 'NX')
        .incr(byIp)
        .expire(byIp, window, 'NX')
        .ttl(byPair)
        .ttl(byIp)
        .exec();
      if (results === null) throw new Error('valkey: транзакция счётчиков входа прервана');
      const value = (index: number): number => {
        const [error, result] = results[index] ?? [new Error('нет ответа'), null];
        if (error) throw error;
        return Number(result);
      };
      const pairBlocked = value(0) > limits.maxAttemptsPerEmail;
      const ipBlocked = value(2) > limits.maxAttemptsPerIp;
      const ttl = Math.max(pairBlocked ? value(4) : 0, ipBlocked ? value(5) : 0, 1);
      return { allowed: !pairBlocked && !ipBlocked, retryAfterSeconds: ttl };
    },

    async failed(email) {
      const key = failuresKey(email);
      const results = await valkey.multi().incr(key).expire(key, window, 'NX').exec();
      const [error, count] = results?.[0] ?? [new Error('valkey: нет ответа'), null];
      if (error) throw error;
      return Number(count) === limits.alertFailuresPerEmail;
    },

    async succeeded(email, ip) {
      await valkey.del(pairKey(email, ip));
    },
  };
}
