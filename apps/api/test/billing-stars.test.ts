import { bearerAuthorization, bootstrapResponseSchema, tmaAuthorization } from '@tema/contracts';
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

const _DAY = 86_400_000;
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
  it('старый endpoint всегда unavailable, даже при включённом флаге; счёт не создаётся', async () => {
    const { token } = await signIn();
    const response = await invoice(token);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'unavailable' });
    expect(calls).toEqual([]);
  });

  it('без сессии — 401', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/billing/stars/invoice',
    });
    expect(response.statusCode).toBe(401);
  });
});
