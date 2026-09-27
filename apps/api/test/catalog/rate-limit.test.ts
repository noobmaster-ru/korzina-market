import { errorResponseSchema } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../helpers.ts';
import { call, type SignedIn, signIn } from './fixtures.ts';

// Rate limit по users.id (§6.4): общий лимит в минуту и отдельный на поиск, значения —
// app_settings. Часы приложения подменяем, чтобы перейти в следующее окно без ожидания.

let ctx: TestContext;
let offsetMs = 0;

beforeAll(async () => {
  ctx = await createTestContext({ deps: { now: () => new Date(Date.now() + offsetMs) } });
  await ctx.db
    .updateTable('app_settings')
    .set({ rate_limit_per_min: 5, search_rate_limit_per_min: 2 })
    .execute();
});

afterAll(async () => {
  await ctx?.close();
});

/** Начало следующего окна: минута + запас, чтобы не попасть на его границу. */
function nextWindow() {
  const now = Date.now() + offsetMs;
  offsetMs += 60_000 - (now % 60_000) + 1_000;
}

async function hit(user: SignedIn, url: string) {
  return call(ctx, user.token, 'GET', url);
}

describe('rate limit (§6.4)', () => {
  it('общий лимит: сверх него — 429 rate_limited с Retry-After; у другого пользователя свой счёт', async () => {
    nextWindow();
    const user = await signIn(ctx);
    const other = await signIn(ctx);
    for (let index = 0; index < 5; index++) {
      expect((await hit(user, '/api/v1/tiles')).statusCode).toBe(200);
    }
    const limited = await hit(user, '/api/v1/faq');
    expect(limited.statusCode).toBe(429);
    expect(errorResponseSchema.parse(limited.json()).error.code).toBe('rate_limited');
    const retryAfter = Number(limited.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);

    expect((await hit(other, '/api/v1/tiles')).statusCode).toBe(200);

    nextWindow();
    expect((await hit(user, '/api/v1/tiles')).statusCode).toBe(200);
  });

  it('поиск — свой лимит поверх общего', async () => {
    nextWindow();
    const user = await signIn(ctx);
    for (let index = 0; index < 2; index++) {
      expect((await hit(user, '/api/v1/search?q=платье')).statusCode).toBe(200);
    }
    expect((await hit(user, '/api/v1/search?q=платье')).statusCode).toBe(429);
    // Общий счёт (3 из 5) ещё не исчерпан.
    expect((await hit(user, '/api/v1/tiles')).statusCode).toBe(200);
  });

  it('ответы 402 тоже считаются: лимит стоит до проверки доступа', async () => {
    nextWindow();
    const user = await signIn(ctx);
    for (let index = 0; index < 5; index++) {
      expect((await hit(user, '/api/v1/suppliers')).statusCode).toBe(402);
    }
    expect((await hit(user, '/api/v1/suppliers')).statusCode).toBe(429);
  });

  it('лимиты читаются из app_settings без перезапуска', async () => {
    nextWindow();
    const user = await signIn(ctx);
    await ctx.db.updateTable('app_settings').set({ rate_limit_per_min: 1 }).execute();
    try {
      expect((await hit(user, '/api/v1/tiles')).statusCode).toBe(200);
      expect((await hit(user, '/api/v1/tiles')).statusCode).toBe(429);
    } finally {
      await ctx.db.updateTable('app_settings').set({ rate_limit_per_min: 5 }).execute();
    }
  });

  it('без сессии — 401 раньше лимита', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/v1/tiles' });
    expect(response.statusCode).toBe(401);
  });
});
