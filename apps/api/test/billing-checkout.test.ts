import {
  bearerAuthorization,
  bootstrapResponseSchema,
  checkoutResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { JOB_QUEUES } from '@tema/db';
import { createYooKassaClient, DEFAULT_RECEIPT_SETTINGS, yookassaProvider } from '@tema/yookassa';
import { createFakeYooKassa, type FakeYooKassa } from '@tema/yookassa/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BillingDeps } from '../src/billing/deps.ts';
import { payLinkKey, signPayLink, verifyPayLink } from '../src/billing/pay-link.ts';
import type { TransactionalJobs } from '../src/jobs.ts';
import {
  BOT_TOKEN,
  createTestContext,
  randomTelegramUser,
  signUser,
  type TestContext,
} from './helpers.ts';

// Оплата картой в Mini App (PLAN §6.2, §8.3 п. 2–3, п. 6; §18 п. 5; этап 5.2): ссылка для
// шторки, редиректор /pay/checkout и вебхук ЮKassa — на подменном сервере ЮKassa.

const RETURN_URL = 'https://t.me/tema_test_bot';
let ctx: TestContext;
let fake: FakeYooKassa;
const queued: { queue: string; data: object }[] = [];

const jobs: TransactionalJobs = {
  async send(_trx, queue, data) {
    queued.push({ queue, data });
    return 'job-id';
  },
};

beforeAll(async () => {
  fake = await createFakeYooKassa();
  const billing: BillingDeps = {
    jobs,
    yookassa: {
      provider: yookassaProvider({
        client: createYooKassaClient({
          shopId: fake.shopId,
          secretKey: fake.secretKey,
          apiUrl: fake.apiUrl,
          retries: 1,
          sleep: async () => {},
        }),
        receipt: DEFAULT_RECEIPT_SETTINGS,
      }),
      returnUrl: RETURN_URL,
    },
    stars: null,
    payLinkKey: payLinkKey(BOT_TOKEN),
  };
  ctx = await createTestContext({ deps: { billing } });
});

afterAll(async () => {
  await ctx?.close();
  await fake?.close();
});

beforeEach(async () => {
  queued.length = 0;
  await ctx.db.updateTable('app_settings').set({ yookassa_enabled_in_miniapp: true }).execute();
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

async function fillForm(token: string) {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/checkout-data',
    headers: { authorization: bearerAuthorization(token) },
    payload: { email: 'buyer@example.com', accept_offer_autopay: true, accept_pd_processing: true },
  });
  expect(response.statusCode).toBe(200);
}

async function checkout(token: string) {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/checkout',
    headers: { authorization: bearerAuthorization(token) },
  });
  expect(response.statusCode, response.body).toBe(200);
  return checkoutResponseSchema.parse(response.json());
}

async function readyUser() {
  const user = await signIn();
  await fillForm(user.token);
  const result = await checkout(user.token);
  if (result.status !== 'ready') throw new Error(`ожидалась ссылка, пришло ${result.status}`);
  return { ...user, url: result.url };
}

const go = (url: string) => ctx.app.inject({ method: 'GET', url });

async function paymentsOf(userId: string) {
  return ctx.db
    .selectFrom('payments')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .execute();
}

describe('POST /api/v1/billing/checkout', () => {
  it('без данных для чека — форма; после формы — ссылка на редиректор с токеном на 30 минут', async () => {
    const { token } = await signIn();
    expect(await checkout(token)).toEqual({ status: 'form_required' });
    await fillForm(token);
    const ready = await checkout(token);
    expect(ready.status).toBe('ready');
    if (ready.status !== 'ready') return;
    expect(ready.url).toMatch(/^\/pay\/checkout\?t=[\w-]+$/);
    const expires = Date.parse(ready.expires_at) - Date.now();
    expect(expires).toBeGreaterThan(29 * 60_000);
    expect(expires).toBeLessThanOrEqual(30 * 60_000);
  });

  it('флаг оплаты картой в Mini App выключен — unavailable', async () => {
    const { token } = await signIn();
    await ctx.db.updateTable('app_settings').set({ yookassa_enabled_in_miniapp: false }).execute();
    expect(await checkout(token)).toEqual({ status: 'unavailable' });
  });

  it('есть подписка с автопродлением — already_subscribed (§7.2: вторая оплата была бы дублем)', async () => {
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
        current_period_start: new Date(Date.now() - 86_400_000),
        current_period_end: new Date(Date.now() + 29 * 86_400_000),
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
    expect(await checkout(token)).toEqual({ status: 'already_subscribed' });
  });
});

describe('GET /pay/checkout', () => {
  it('создаёт платёж ЮKassa по строке payments и ведёт на форму оплаты; повторный переход — тот же платёж', async () => {
    const { userId, url } = await readyUser();
    const before = fake.requests.length;
    const response = await go(url);
    expect(response.statusCode).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');

    const [row] = await paymentsOf(userId);
    const payment = fake.payments.get(row?.provider_payment_id ?? '');
    expect(payment).toBeDefined();
    expect(response.headers.location).toBe(payment?.confirmation?.confirmation_url);
    expect(row).toMatchObject({
      provider: 'yookassa',
      kind: 'initial',
      amount: 49_900,
      status: 'pending',
      confirmation_url: payment?.confirmation?.confirmation_url,
    });
    const nonce = verifyPayLink(
      payLinkKey(BOT_TOKEN),
      url.slice('/pay/checkout?t='.length),
      new Date(),
    )?.nonce;
    expect(row?.idempotence_key).toBe(`mini-${nonce}`);
    expect(row?.link_token).toBe(nonce);

    const sent = fake.requests[before];
    expect(sent).toMatchObject({ method: 'POST', idempotenceKey: `mini-${nonce}` });
    expect(sent?.body).toMatchObject({
      amount: { value: '499.00', currency: 'RUB' },
      capture: true,
      save_payment_method: true,
      confirmation: { type: 'redirect', return_url: RETURN_URL },
      description: 'Подписка Корзина',
      metadata: { payment_row_id: row?.id, kind: 'initial', period_no: '1' },
      receipt: { customer: { email: 'buyer@example.com' } },
    });

    // Повторный переход (двойной тап, перезагрузка) — тот же платёж без нового запроса.
    const again = await go(url);
    expect(again.statusCode).toBe(302);
    expect(again.headers.location).toBe(response.headers.location);
    expect(fake.requests.length).toBe(before + 1);
    expect(await paymentsOf(userId)).toHaveLength(1);
  });

  it('ЮKassa не ответила — страница «попробуйте ещё раз», строка ждёт; повтор создаёт платёж с тем же ключом', async () => {
    const { userId, url } = await readyUser();
    fake.failNext({ status: 503 }, 2);
    const failed = await go(url);
    expect(failed.statusCode).toBe(503);
    expect(failed.headers['content-type']).toContain('text/html');
    expect(failed.body).toContain('Не удалось открыть оплату');
    expect(failed.body).toContain(RETURN_URL);
    expect((await paymentsOf(userId))[0]).toMatchObject({
      status: 'creating',
      provider_payment_id: null,
    });

    const retry = await go(url);
    expect(retry.statusCode).toBe(302);
    expect((await paymentsOf(userId))[0]?.status).toBe('pending');
    const keys = fake.requests.slice(-3).map((request) => request.idempotenceKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('подделанный, чужой или просроченный токен — «ссылка устарела»; оплаченный — «оплата уже прошла»', async () => {
    const { url, userId } = await readyUser();
    expect((await go(`${url}x`)).statusCode).toBe(410);
    expect((await go('/pay/checkout')).statusCode).toBe(410);
    const expired = signPayLink(payLinkKey(BOT_TOKEN), userId, new Date(Date.now() - 31 * 60_000));
    const old = await go(`/pay/checkout?t=${expired.token}`);
    expect(old.statusCode).toBe(410);
    expect(old.body).toContain('Ссылка устарела');
    const forged = signPayLink(
      payLinkKey('1:другой-токен-бота-другой-токен-бота'),
      userId,
      new Date(),
    );
    expect((await go(`/pay/checkout?t=${forged.token}`)).statusCode).toBe(410);

    await go(url);
    await ctx.db
      .updateTable('payments')
      .set({ status: 'succeeded', paid_at: new Date() })
      .where('user_id', '=', userId)
      .execute();
    const paid = await go(url);
    expect(paid.statusCode).toBe(200);
    expect(paid.body).toContain('Оплата уже прошла');
  });

  it('флаг выключили после выдачи ссылки — «недоступна», платёж не создаётся', async () => {
    const { url, userId } = await readyUser();
    await ctx.db.updateTable('app_settings').set({ yookassa_enabled_in_miniapp: false }).execute();
    const response = await go(url);
    expect(response.statusCode).toBe(503);
    expect(response.body).toContain('временно недоступна');
    expect(await paymentsOf(userId)).toEqual([]);
  });
});

describe('POST /api/webhooks/yookassa', () => {
  const notification = {
    type: 'notification',
    event: 'payment.succeeded',
    object: { id: 'yk-webhook-1', status: 'succeeded' },
  };
  const post = (remoteAddress: string, payload: unknown) =>
    ctx.app.inject({
      method: 'POST',
      url: '/api/webhooks/yookassa',
      remoteAddress,
      payload: payload as object,
    });

  it('с адреса ЮKassa — запись и задача одной транзакцией, ответ 200 сразу', async () => {
    const response = await post('185.71.76.10', notification);
    expect(response.statusCode).toBe(200);
    const event = await ctx.db
      .selectFrom('webhook_events')
      .selectAll()
      .where('object_id', '=', 'yk-webhook-1')
      .executeTakeFirstOrThrow();
    expect(event).toMatchObject({
      provider: 'yookassa',
      event: 'payment.succeeded',
      source_ip: '185.71.76.10',
      payload: notification,
      processed_at: null,
    });
    expect(queued).toEqual([
      { queue: JOB_QUEUES.yookassaProcessEvent, data: { event_id: event.id } },
    ]);
  });

  it('чужой адрес — 403, тело не уведомление — 400; ничего не записано', async () => {
    const before = await ctx.db.selectFrom('webhook_events').select('id').execute();
    expect((await post('203.0.113.7', notification)).statusCode).toBe(403);
    expect((await post('185.71.76.10', { hello: 'world' })).statusCode).toBe(400);
    expect(await ctx.db.selectFrom('webhook_events').select('id').execute()).toHaveLength(
      before.length,
    );
    expect(queued).toEqual([]);
  });
});
