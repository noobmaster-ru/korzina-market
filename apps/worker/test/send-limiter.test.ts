import { createSendLimiter, SEND_LIMIT_GLOBAL_KEY, sendLimitChatKey } from '@tema/telegram';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestValkey, type TestValkey } from './bot-helpers.ts';

// Общий лимитер отправки (PLAN §7.3, @tema/telegram send-limiter.ts) на настоящем Valkey:
// ведро токенов и пауза чата — в Lua со временем Valkey, приоритеты ответа, транзакционных
// и отложенных.

let valkey: TestValkey;

beforeAll(() => {
  valkey = createTestValkey();
});

afterAll(async () => {
  await valkey?.cleanup();
});

beforeEach(async () => {
  await valkey.client.del(SEND_LIMIT_GLOBAL_KEY, sendLimitChatKey(1), sendLimitChatKey(2));
});

describe('createSendLimiter', () => {
  it('в один чат — не чаще паузы; другой чат не ждёт', async () => {
    const limiter = createSendLimiter({ store: valkey.client, chatIntervalMs: 300 });
    const started = Date.now();
    expect(await limiter.acquire(1, 'transactional')).toBe(true);
    expect(await limiter.acquire(2, 'transactional')).toBe(true);
    expect(Date.now() - started).toBeLessThan(150);
    expect(await limiter.acquire(1, 'transactional')).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
  });

  it('ответ на апдейт не ждёт ни паузы чата, ни пустого ведра', async () => {
    const limiter = createSendLimiter({
      store: valkey.client,
      perSecond: 2,
      chatIntervalMs: 5_000,
    });
    const started = Date.now();
    for (let i = 0; i < 5; i += 1) expect(await limiter.acquire(1, 'reply')).toBe(true);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('отложенные оставляют запас транзакционным; дольше maxWaitMs — false', async () => {
    const limiter = createSendLimiter({
      store: valkey.client,
      perSecond: 3,
      backgroundReserve: 2,
      chatIntervalMs: 0,
      maxWaitMs: 100,
    });
    // Ведро на 3: отложенное берёт токен, только если после него останется 2.
    expect(await limiter.acquire(1, 'background')).toBe(true);
    expect(await limiter.acquire(2, 'background')).toBe(false);
    // Транзакционному запас доступен.
    expect(await limiter.acquire(2, 'transactional')).toBe(true);
    expect(await limiter.acquire(1, 'transactional')).toBe(true);
    expect(await limiter.acquire(2, 'transactional')).toBe(false);
  });

  it('ответы уводят ведро в минус — остальные ждут дольше, но не бесконечно', async () => {
    const limiter = createSendLimiter({
      store: valkey.client,
      perSecond: 10,
      chatIntervalMs: 0,
      maxWaitMs: 5_000,
    });
    for (let i = 0; i < 12; i += 1) await limiter.acquire(1, 'reply');
    const started = Date.now();
    expect(await limiter.acquire(2, 'transactional')).toBe(true);
    // Минус 2 и нужен 1 токен: ≈300 мс при 10 в секунду.
    expect(Date.now() - started).toBeGreaterThanOrEqual(200);
  });
});
