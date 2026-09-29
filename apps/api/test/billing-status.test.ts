import {
  bearerAuthorization,
  billingStatusSchema,
  bootstrapResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, randomTelegramUser, signUser, type TestContext } from './helpers.ts';

// «Настройки» и «Отменить подписку» (PLAN §6.2 `/v1/billing`, §8.3 «Отключение автопродления»,
// 376-ФЗ; этап 5.3).

const DAY = 86_400_000;
let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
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
        title: 'Подписка ТЕМА',
        period_label: '/мес',
        price_rub: 49_900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 30,
      },
      status: 'inactive',
      access_until: null,
      days_left: 0,
      auto_renew: false,
      next_charge_at: null,
      next_charge_amount: null,
      provider: null,
      card: null,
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

  it('Stars — до этапа 5.4 409; без подписки — 200 со статусом; только enabled: false', async () => {
    const stars = await signIn();
    await subscribe(stars.userId, 'stars');
    expect((await cancel(stars.token)).statusCode).toBe(409);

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
