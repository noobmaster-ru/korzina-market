import { bearerAuthorization, bootstrapResponseSchema, tmaAuthorization } from '@tema/contracts';
import { parseStarsPayload, STARS_SUBSCRIPTION_PERIOD_S } from '@tema/telegram/bot-api';
import { Api } from 'grammy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { payLinkKey } from '../src/billing/pay-link.ts';
import type { TransactionalJobs } from '../src/jobs.ts';
import {
  BOT_TOKEN,
  createTestContext,
  randomTelegramUser,
  signUser,
  type TestContext,
} from './helpers.ts';

// Счёт Stars для шторки оплаты (PLAN §6.2, §8.4 п. 1; этап 5.4): `createInvoiceLink` через
// Bot API — здесь без сети: трансформер grammY отвечает сам и записывает вызовы.

const DAY = 86_400_000;
const INVOICE_URL = 'https://t.me/$TestInvoiceLink';
let ctx: TestContext;
const calls: { method: string; payload: Record<string, unknown> }[] = [];
let failNext = false;

const jobs: TransactionalJobs = {
  async send() {
    return 'job-id';
  },
};

beforeAll(async () => {
  const api = new Api(BOT_TOKEN);
  api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (failNext) {
      failNext = false;
      return { ok: false, error_code: 502, description: 'Bad Gateway' } as never;
    }
    return { ok: true, result: INVOICE_URL } as never;
  });
  ctx = await createTestContext({
    deps: {
      billing: { jobs, yookassa: null, stars: { api }, payLinkKey: payLinkKey(BOT_TOKEN) },
    },
  });
});

afterAll(async () => {
  await ctx?.close();
});

beforeEach(async () => {
  calls.length = 0;
  await ctx.db.updateTable('app_settings').set({ stars_enabled: true }).execute();
});

async function signIn() {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(signUser(randomTelegramUser())) },
  });
  const body = bootstrapResponseSchema.parse(response.json());
  return { token: body.session.token, userId: body.user.id };
}

function invoice(token: string) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/stars/invoice',
    headers: { authorization: bearerAuthorization(token) },
  });
}

describe('POST /api/v1/billing/stars/invoice', () => {
  it('счёт-подписка на 30 дней по цене тарифа, payload — этот пользователь', async () => {
    const { token, userId } = await signIn();
    const response = await invoice(token);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ status: 'ready', url: INVOICE_URL });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.method).toBe('createInvoiceLink');
    expect(call?.payload).toMatchObject({
      title: 'Подписка ТЕМА',
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'Подписка ТЕМА', amount: 299 }],
      subscription_period: STARS_SUBSCRIPTION_PERIOD_S,
    });
    expect(parseStarsPayload(String(call?.payload.payload))).toEqual({ userId });
    // Каждый счёт — свой нонс: резерв pre_checkout не спутает две попытки.
    await invoice(token);
    expect(calls[1]?.payload.payload).not.toBe(call?.payload.payload);
  });

  it('флаг Stars выключен — unavailable, Bot API не трогаем', async () => {
    await ctx.db.updateTable('app_settings').set({ stars_enabled: false }).execute();
    const { token } = await signIn();
    const response = await invoice(token);
    expect(response.json()).toEqual({ status: 'unavailable' });
    expect(calls).toEqual([]);
  });

  it('подписка с автопродлением уже есть — already_subscribed', async () => {
    const { token, userId } = await signIn();
    const plan = await ctx.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    await ctx.db
      .insertInto('subscriptions')
      .values({
        user_id: userId,
        plan_id: plan.id,
        provider: 'stars',
        auto_renew: true,
        current_period_start: new Date(Date.now() - DAY),
        current_period_end: new Date(Date.now() + 29 * DAY),
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
    const response = await invoice(token);
    expect(response.json()).toEqual({ status: 'already_subscribed' });
    expect(calls).toEqual([]);
  });

  it('Bot API не ответил — 500, шторка предложит повторить', async () => {
    const { token } = await signIn();
    failNext = true;
    const response = await invoice(token);
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'internal' } });
  });

  it('без сессии — 401', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/billing/stars/invoice',
    });
    expect(response.statusCode).toBe(401);
  });
});
