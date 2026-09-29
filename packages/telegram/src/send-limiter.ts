import type { ExternalId } from '@tema/platform';

// Общий лимитер отправки в Bot API (PLAN §7.3; этап 4.6): одно ведро токенов в Valkey на все
// процессы, которые пишут сообщения, — глобально ≈25 в секунду (лимит Telegram ≈30) и не чаще
// раза в секунду в один чат. Приоритеты:
// - `reply` — ответ на апдейт: не ждёт ни ведра, ни паузы чата, но токен берёт (ведро может
//   уйти в минус — отложенные подождут дольше);
// - `transactional` — B6, ссылка в канал: ждёт токен и паузу чата;
// - `background` — B3, B4 по окончании доступа: ждёт, пока в ведре не останется запас под
//   транзакционные (`backgroundReserve`).
// Время — часы Valkey (`TIME`), а не процессов: у worker и бота часы могут расходиться.
// 429 от Telegram всё равно возможен (лимиты не документированы) — его ждёт auto-retry (retry.ts).

/** Клиент Valkey для лимитера: `eval` iovalkey (keyPrefix клиента применяется к KEYS). */
export interface LimiterStore {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

export type SendPriority = 'reply' | 'transactional' | 'background';

export interface SendLimiterOptions {
  readonly store: LimiterStore;
  /** Сообщений в секунду на всех; ёмкость ведра та же — всплеск не больше секунды отправки. */
  readonly perSecond?: number;
  /** Пауза между сообщениями в один чат, мс. */
  readonly chatIntervalMs?: number;
  /** Сколько токенов отложенные оставляют транзакционным. */
  readonly backgroundReserve?: number;
  /** Сколько ждать своей очереди, мс; дольше — `false`, задачу повторит pg-boss. */
  readonly maxWaitMs?: number;
  /** Для тестов: пауза между попытками. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface SendLimiter {
  /** `true` — можно отправлять; `false` — ждать пришлось бы дольше `maxWaitMs`. */
  acquire(chatId: ExternalId, priority: SendPriority, signal?: AbortSignal): Promise<boolean>;
}

export const SEND_LIMIT_DEFAULTS = {
  perSecond: 25,
  chatIntervalMs: 1_000,
  backgroundReserve: 5,
  maxWaitMs: 30_000,
} as const;

/**
 * KEYS[1] — ведро (hash tokens, ts), KEYS[2] — чат (момент, раньше которого писать нельзя).
 * ARGV: токенов в секунду, ёмкость, запас, пауза чата (мс), 1 — ответ без ожидания.
 * Ответ: 0 — токен взят; иначе — сколько миллисекунд подождать до следующей попытки.
 */
const SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local rate = tonumber(ARGV[1])
local burst = tonumber(ARGV[2])
local reserve = tonumber(ARGV[3])
local interval = tonumber(ARGV[4])
local force = ARGV[5] == '1'
local bucket = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(bucket[1])
local ts = tonumber(bucket[2])
if tokens == nil or ts == nil then
  tokens = burst
  ts = now
end
tokens = math.min(burst, tokens + math.max(0, now - ts) * rate / 1000)
local chat_next = tonumber(redis.call('GET', KEYS[2]) or '0')
if not force then
  local wait = 0
  if tokens < 1 + reserve then
    wait = math.ceil((1 + reserve - tokens) * 1000 / rate)
  end
  if chat_next > now then
    wait = math.max(wait, chat_next - now)
  end
  if wait > 0 then
    return wait
  end
end
tokens = math.max(tokens - 1, -burst)
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', tostring(now))
redis.call('PEXPIRE', KEYS[1], 60000)
redis.call('SET', KEYS[2], tostring(math.max(chat_next, now) + interval), 'PX', interval + 60000)
return 0
`;

export const SEND_LIMIT_GLOBAL_KEY = 'tg:send:global';
export const sendLimitChatKey = (chatId: ExternalId): string => `tg:send:chat:${chatId}`;

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createSendLimiter(options: SendLimiterOptions): SendLimiter {
  const perSecond = options.perSecond ?? SEND_LIMIT_DEFAULTS.perSecond;
  const chatIntervalMs = options.chatIntervalMs ?? SEND_LIMIT_DEFAULTS.chatIntervalMs;
  const backgroundReserve = options.backgroundReserve ?? SEND_LIMIT_DEFAULTS.backgroundReserve;
  const maxWaitMs = options.maxWaitMs ?? SEND_LIMIT_DEFAULTS.maxWaitMs;
  const sleep = options.sleep ?? defaultSleep;
  return {
    async acquire(chatId, priority, signal) {
      const deadline = Date.now() + maxWaitMs;
      const reserve = priority === 'background' ? backgroundReserve : 0;
      for (;;) {
        const wait = Number(
          await options.store.eval(
            SCRIPT,
            2,
            SEND_LIMIT_GLOBAL_KEY,
            sendLimitChatKey(chatId),
            perSecond,
            perSecond,
            reserve,
            chatIntervalMs,
            priority === 'reply' ? 1 : 0,
          ),
        );
        if (wait <= 0) return true;
        if (Date.now() + wait > deadline) return false;
        await sleep(wait, signal);
      }
    },
  };
}
