import { createHash } from 'node:crypto';
import {
  AUTORENEW_CONSENT_TEXT,
  type AutorenewTerms,
  bearerAuthorization,
  billingStatusSchema,
  bootstrapResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { JOB_QUEUES } from '@tema/db';
import { sql } from 'kysely';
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

// «Настройки» и «Отменить подписку» (PLAN §6.2 `/v1/billing`, §8.3 «Отключение автопродления»,
// 376-ФЗ; этап 5.3).

const DAY = 86_400_000;
let ctx: TestContext;
const queued: { queue: string; data: object }[] = [];
const jobs: TransactionalJobs = {
  async send(_trx, queue, data) {
    queued.push({ queue, data });
    return 'job-id';
  },
};

beforeAll(async () => {
  ctx = await createTestContext({
    deps: { billing: { jobs, yookassa: null, stars: null, payLinkKey: payLinkKey(BOT_TOKEN) } },
  });
});

beforeEach(() => {
  queued.length = 0;
});

afterAll(async () => {
  await ctx?.close();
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

async function billing(token: string) {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/billing',
    headers: { authorization: bearerAuthorization(token) },
  });
  expect(response.statusCode, response.body).toBe(200);
  return billingStatusSchema.parse(response.json());
}

function cancel(token: string) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/autorenew',
    headers: { authorization: bearerAuthorization(token), 'user-agent': 'Telegram iOS' },
    payload: { enabled: false },
  });
}

async function subscribe(userId: string, provider: 'yookassa' | 'stars') {
  const plan = await ctx.db
    .selectFrom('plans')
    .select('id')
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
  const method =
    provider === 'yookassa'
      ? await ctx.db
          .insertInto('payment_methods')
          .values({
            user_id: userId,
            provider_pm_id: `pm-${userId}`,
            type: 'bank_card',
            card_last4: '4477',
            card_type: 'MasterCard',
          })
          .returning('id')
          .executeTakeFirstOrThrow()
      : null;
  const end = new Date(Date.now() + 20 * DAY);
  const sub = await ctx.db
    .insertInto('subscriptions')
    .values({
      user_id: userId,
      plan_id: plan.id,
      provider,
      auto_renew: true,
      current_period_start: new Date(Date.now() - 10 * DAY),
      current_period_end: end,
      next_charge_at: provider === 'yookassa' ? end : null,
      payment_method_id: method?.id ?? null,
      price_amount: provider === 'yookassa' ? 49_900 : 299,
      price_currency: provider === 'yookassa' ? 'RUB' : 'XTR',
      period_days: 30,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { subscriptionId: sub.id, methodId: method?.id ?? null, end };
}

describe('GET /api/v1/billing', () => {
  it('нет доступа [9327]: неактивен, периода нет, автопродление выключено, списаний нет', async () => {
    const { token } = await signIn();
    expect(await billing(token)).toEqual({
      plan: {
        title: 'Подписка Корзина',
        period_label: '/мес',
        price_rub: 49_900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 0,
      },
      status: 'inactive',
      access_until: null,
      days_left: 0,
      auto_renew: false,
      next_charge_at: null,
      next_charge_amount: null,
      provider: null,
      card: null,
      subscription_id: null,
      can_enable_autorenew: false,
      renewal_terms: null,
    });
  });

  it('триал — до конца бесплатного месяца, без списаний', async () => {
    const { token, userId } = await signIn();
    await sql`
      UPDATE users SET trial_started_at = now() - interval '5 days',
        trial_ends_at = now() + interval '25 days' + interval '1 hour'
      WHERE id = ${userId}
    `.execute(ctx.db);
    expect(await billing(token)).toMatchObject({
      status: 'trial',
      days_left: 25,
      auto_renew: false,
      next_charge_at: null,
    });
  });

  it('оплачено, автопродление [9305]: дата и сумма следующего списания, карта', async () => {
    const { token, userId } = await signIn();
    const { end } = await subscribe(userId, 'yookassa');
    expect(await billing(token)).toMatchObject({
      status: 'paid',
      access_until: end.toISOString(),
      days_left: 19,
      auto_renew: true,
      next_charge_at: end.toISOString(),
      next_charge_amount: { amount: 49_900, currency: 'RUB' },
      provider: 'yookassa',
      card: { last4: '4477', type: 'MasterCard' },
    });
  });
});

describe('POST /api/v1/billing/autorenew — «Отменить подписку» (376-ФЗ)', () => {
  it('ЮKassa: автопродление выключено, способ оплаты отозван, отказ записан; доступ до конца периода', async () => {
    const { token, userId } = await signIn();
    const { subscriptionId, methodId, end } = await subscribe(userId, 'yookassa');
    const response = await cancel(token);
    expect(response.statusCode, response.body).toBe(200);
    expect(billingStatusSchema.parse(response.json())).toMatchObject({
      status: 'paid',
      access_until: end.toISOString(),
      auto_renew: false,
      next_charge_at: null,
      next_charge_amount: null,
    });
    expect(
      await ctx.db
        .selectFrom('subscriptions')
        .select(['auto_renew', 'next_charge_at', 'status'])
        .where('id', '=', subscriptionId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ auto_renew: false, next_charge_at: null, status: 'active' });
    const method = await ctx.db
      .selectFrom('payment_methods')
      .select(['status', 'revoked_at'])
      .where('id', '=', methodId ?? '')
      .executeTakeFirstOrThrow();
    expect(method.status).toBe('revoked_by_user');
    expect(method.revoked_at).toBeInstanceOf(Date);
    expect(
      await ctx.db
        .selectFrom('consent_revocations')
        .select(['reason', 'channel', 'ua'])
        .where('user_id', '=', userId)
        .execute(),
    ).toEqual([{ reason: 'user_request', channel: 'miniapp', ua: 'Telegram iOS' }]);

    // Повторное нажатие — тот же статус, второй записи нет.
    expect((await cancel(token)).statusCode).toBe(200);
    expect(
      await ctx.db
        .selectFrom('consent_revocations')
        .select('id')
        .where('user_id', '=', userId)
        .execute(),
    ).toHaveLength(1);
  });

  it('Stars — флаг у нас и отмена у Telegram (stars.cancel); без подписки — 200; только enabled: false', async () => {
    const stars = await signIn();
    const { subscriptionId, end } = await subscribe(stars.userId, 'stars');
    const canceled = await cancel(stars.token);
    expect(canceled.statusCode, canceled.body).toBe(200);
    // Доступ до конца периода, автопродления нет — и в ответе, и в БД (§8.1).
    expect(billingStatusSchema.parse(canceled.json())).toMatchObject({
      status: 'paid',
      access_until: end.toISOString(),
      auto_renew: false,
      next_charge_at: null,
      provider: 'stars',
    });
    const row = await ctx.db
      .selectFrom('subscriptions')
      .select(['auto_renew', 'status'])
      .where('id', '=', subscriptionId)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ auto_renew: false, status: 'active' });
    expect(queued).toEqual([
      { queue: JOB_QUEUES.starsCancel, data: { subscription_id: subscriptionId } },
    ]);
    // Способа оплаты у Stars нет — строки отказа по 376-ФЗ тоже.
    expect(
      await ctx.db
        .selectFrom('consent_revocations')
        .select('id')
        .where('user_id', '=', stars.userId)
        .execute(),
    ).toEqual([]);
    // Повторное нажатие — отменять нечего, задач больше нет.
    expect((await cancel(stars.token)).statusCode).toBe(200);
    expect(queued).toHaveLength(1);

    const nothing = await signIn();
    const response = await cancel(nothing.token);
    expect(response.statusCode).toBe(200);
    expect(billingStatusSchema.parse(response.json()).status).toBe('inactive');

    const enable = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/billing/autorenew',
      headers: { authorization: bearerAuthorization(nothing.token) },
      payload: { enabled: true },
    });
    expect(enable.statusCode).toBe(400);
  });
});

async function renewalBody(token: string) {
  const snapshot = await billing(token);
  expect(snapshot.can_enable_autorenew).toBe(true);
  expect(snapshot.renewal_terms).not.toBeNull();
  return {
    enabled: true,
    subscription_id: snapshot.subscription_id,
    accept_autopay: true,
    expected_terms: snapshot.renewal_terms,
  };
}
function enable(token: string, body: object) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/autorenew',
    headers: { authorization: bearerAuthorization(token), 'user-agent': 'Telegram iOS' },
    payload: body,
  });
}

describe('возобновление автопродления: новое согласие, без платежа сейчас', () => {
  it('фиксированная цена; параллельные включения идемпотентны; отказ остаётся в истории, период не меняется', async () => {
    const { token, userId } = await signIn();
    const { subscriptionId, methodId, end } = await subscribe(userId, 'yookassa');
    await ctx.db
      .updateTable('subscriptions')
      .set({ price_amount: 59_900 })
      .where('id', '=', subscriptionId)
      .execute();
    await cancel(token);
    const body = await renewalBody(token);
    expect(body.expected_terms).toMatchObject({
      amount: 59_900,
      period_days: 30,
      next_charge_at: end.toISOString(),
    });
    const results = await Promise.all([enable(token, body), enable(token, body)]);
    for (const response of results) {
      expect(response.statusCode, response.body).toBe(200);
      expect(billingStatusSchema.parse(response.json())).toMatchObject({
        status: 'paid',
        auto_renew: true,
        access_until: end.toISOString(),
        next_charge_at: end.toISOString(),
        next_charge_amount: { amount: 59_900, currency: 'RUB' },
        can_enable_autorenew: false,
        renewal_terms: null,
      });
    }
    const consents = await ctx.db
      .selectFrom('consents')
      .selectAll()
      .where('user_id', '=', userId)
      .execute();
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({
      type: 'autopay',
      document_id: body.expected_terms?.document_id,
      text_sha256: createHash('sha256').update(AUTORENEW_CONSENT_TEXT).digest('hex'),
      channel: 'miniapp',
      ua: 'Telegram iOS',
      launch_data_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      ip: expect.any(String),
    });
    expect(
      await ctx.db
        .selectFrom('payment_methods')
        .select(['status', 'revoked_at', 'consent_id'])
        .where('id', '=', methodId ?? '')
        .executeTakeFirstOrThrow(),
    ).toEqual({ status: 'active', revoked_at: null, consent_id: consents[0]?.id });
    expect(
      await ctx.db
        .selectFrom('consent_revocations')
        .select('id')
        .where('user_id', '=', userId)
        .execute(),
    ).toHaveLength(1);
    expect(
      await ctx.db.selectFrom('payments').select('id').where('user_id', '=', userId).execute(),
    ).toEqual([]);
    expect(queued).toEqual([]);
    // Новый отказ запрещает списания снова, не изменяя конец оплаченного доступа.
    expect(billingStatusSchema.parse((await cancel(token)).json())).toMatchObject({
      auto_renew: false,
      access_until: end.toISOString(),
    });
    expect(
      await ctx.db
        .selectFrom('consent_revocations')
        .select('id')
        .where('user_id', '=', userId)
        .execute(),
    ).toHaveLength(2);
    expect((await enable(token, body)).statusCode).toBe(409); // Старое подтверждение не снимает новый отказ.
    expect((await enable(token, await renewalBody(token))).statusCode).toBe(200);
    expect(
      await ctx.db.selectFrom('consents').select('id').where('user_id', '=', userId).execute(),
    ).toHaveLength(2);
  });

  it('галочка, подписка и показанные условия обязательны; устаревшие сумма/дата/редакция — 409 без согласия', async () => {
    const { token, userId } = await signIn();
    await subscribe(userId, 'yookassa');
    await cancel(token);
    const body = await renewalBody(token);
    for (const payload of [
      { enabled: true },
      { ...body, accept_autopay: false },
      { ...body, expected_terms: undefined },
    ]) {
      expect((await enable(token, payload)).statusCode).toBe(400);
    }
    for (const changed of [
      { amount: 1 },
      { next_charge_at: new Date(0).toISOString() },
      { period_days: 7 },
      { document_id: '0190aaaa-0000-7000-8000-000000000009' },
    ]) {
      expect(
        (await enable(token, { ...body, expected_terms: { ...body.expected_terms, ...changed } }))
          .statusCode,
      ).toBe(409);
    }
    expect(
      await ctx.db.selectFrom('consents').select('id').where('user_id', '=', userId).execute(),
    ).toEqual([]);
    expect((await billing(token)).auto_renew).toBe(false);
  });

  it.each([
    'expired',
    'period_ended',
    'invalid',
    'foreign',
    'stars',
    'no_card',
    'card_expires',
    'unpaid',
  ] as const)(
    '%s: нельзя вернуть автосписания, новая оплата доступна обычным путём',
    async (reason) => {
      const { token, userId } = await signIn();
      const { subscriptionId, methodId } = await subscribe(
        userId,
        reason === 'stars' ? 'stars' : 'yookassa',
      );
      await cancel(token);
      const before = await billing(token);
      const expectedTerms: AutorenewTerms = before.renewal_terms ?? {
        amount: 49_900,
        period_days: 30,
        next_charge_at: new Date(Date.now() + DAY).toISOString(),
        document_id: '0190aaaa-0000-7000-8000-000000000009',
        revocation_id: null,
      };
      let actorToken = token;
      if (reason === 'expired')
        await ctx.db
          .updateTable('subscriptions')
          .set({ status: 'expired', expired_at: new Date() })
          .where('id', '=', subscriptionId)
          .execute();
      if (reason === 'period_ended')
        await ctx.db
          .updateTable('subscriptions')
          .set({ current_period_end: new Date(Date.now() - 1000) })
          .where('id', '=', subscriptionId)
          .execute();
      if (reason === 'invalid')
        await ctx.db
          .updateTable('payment_methods')
          .set({ status: 'invalid', revoked_at: null })
          .where('id', '=', methodId ?? '')
          .execute();
      if (reason === 'no_card')
        await ctx.db
          .updateTable('subscriptions')
          .set({ payment_method_id: null })
          .where('id', '=', subscriptionId)
          .execute();
      if (reason === 'card_expires')
        await ctx.db
          .updateTable('payment_methods')
          .set({ expiry_year: 2020, expiry_month: 1 })
          .where('id', '=', methodId ?? '')
          .execute();
      if (reason === 'unpaid')
        await ctx.db.deleteFrom('subscriptions').where('id', '=', subscriptionId).execute();
      if (reason === 'foreign') actorToken = (await signIn()).token;
      const response = await enable(actorToken, {
        enabled: true,
        subscription_id: subscriptionId,
        accept_autopay: true,
        expected_terms: expectedTerms,
      });
      expect(response.statusCode, response.body).toBe(409);
      expect((await billing(actorToken)).can_enable_autorenew).toBe(false);
      expect(
        await ctx.db.selectFrom('consents').select('id').where('user_id', '=', userId).execute(),
      ).toEqual([]);
    },
  );
});
