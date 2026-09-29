import type { AdminUserBilling } from '@tema/contracts';
import { JOB_QUEUES } from '@tema/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminTestContext,
  auditOf,
  createAdminTestContext,
  json,
  type TestAdmin,
} from './helpers.ts';

// Оплата пользователя в админке (PLAN §11, §8.3 п. 9; этап 5.2): подписки, платежи с
// возвратами, согласия; «Вернуть платёж» — строка refunds, задача billing.refund и аудит.

let t: AdminTestContext;
let admin: TestAdmin;
let cookie: string;
let moderatorCookie: string;

beforeAll(async () => {
  t = await createAdminTestContext();
  admin = await t.createAdmin('admin');
  cookie = await t.login(admin);
  moderatorCookie = await t.login(await t.createAdmin('moderator'));
});

afterAll(async () => {
  await t?.close();
});

const api = (path: string) => `/api/admin/v1/${path}`;

async function seed() {
  const user = await t.db
    .insertInto('users')
    .values({ email: 'buyer@example.com' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const plan = await t.db
    .selectFrom('plans')
    .select('id')
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
  const method = await t.db
    .insertInto('payment_methods')
    .values({
      user_id: user.id,
      provider_pm_id: `pm-${user.id}`,
      type: 'bank_card',
      card_first6: '555555',
      card_last4: '4477',
      card_type: 'MasterCard',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const start = new Date('2026-09-29T12:00:00Z');
  const end = new Date('2026-10-29T12:00:00Z');
  const subscription = await t.db
    .insertInto('subscriptions')
    .values({
      user_id: user.id,
      plan_id: plan.id,
      provider: 'yookassa',
      auto_renew: true,
      current_period_start: start,
      current_period_end: end,
      next_charge_at: end,
      payment_method_id: method.id,
      price_amount: 49_900,
      price_currency: 'RUB',
      period_days: 30,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const paid = await t.db
    .insertInto('payments')
    .values({
      user_id: user.id,
      subscription_id: subscription.id,
      provider: 'yookassa',
      provider_payment_id: `yk-${user.id}`,
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'succeeded',
      idempotence_key: `mini-${user.id}`,
      period_no: 1,
      period_start: start,
      period_end: end,
      paid_at: start,
      processed_at: start,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const canceled = await t.db
    .insertInto('payments')
    .values({
      user_id: user.id,
      provider: 'yookassa',
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'canceled',
      idempotence_key: `bot-${user.id}`,
      cancellation_reason: 'expired_on_confirmation',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const offer = await t.db
    .selectFrom('legal_documents')
    .select('id')
    .where('type', '=', 'offer')
    .executeTakeFirstOrThrow();
  await t.db
    .insertInto('consents')
    .values({
      user_id: user.id,
      type: 'offer',
      document_id: offer.id,
      text_sha256: 'a'.repeat(64),
      channel: 'miniapp',
    })
    .execute();
  return {
    userId: user.id,
    paidId: paid.id,
    canceledId: canceled.id,
    subscriptionId: subscription.id,
  };
}

describe('GET users/:id/billing', () => {
  it('подписки с маской карты, платежи с остатком к возврату, согласия с версией документа', async () => {
    const { userId, paidId, canceledId } = await seed();
    const response = await t.request('GET', api(`users/${userId}/billing`), { cookie });
    expect(response.statusCode, response.body).toBe(200);
    const billing = json<AdminUserBilling>(response);
    expect(billing.subscriptions).toEqual([
      expect.objectContaining({
        provider: 'yookassa',
        status: 'active',
        auto_renew: true,
        price_amount: 49_900,
        card: { first6: '555555', last4: '4477', type: 'MasterCard', status: 'active' },
      }),
    ]);
    const byId = new Map(billing.payments.map((payment) => [payment.id, payment]));
    expect(byId.get(paidId)).toMatchObject({
      status: 'succeeded',
      refundable: 49_900,
      refunds: [],
    });
    expect(byId.get(canceledId)).toMatchObject({
      status: 'canceled',
      refundable: 0,
      cancellation_reason: 'expired_on_confirmation',
    });
    expect(billing.consents).toEqual([
      expect.objectContaining({
        type: 'offer',
        channel: 'miniapp',
        document: { type: 'offer', version: 'draft-2026-09-29', title: 'Публичная оферта' },
      }),
    ]);
  });

  it('модератору — 403, чужой id — 404', async () => {
    const { userId } = await seed();
    expect(
      (await t.request('GET', api(`users/${userId}/billing`), { cookie: moderatorCookie }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await t.request('GET', api('users/0190aaaa-0000-7000-8000-000000000000/billing'), {
          cookie,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('POST payments/:id/refund', () => {
  it('частичный и остаток: строки refunds с автором, задачи billing.refund, аудит; больше остатка — 409', async () => {
    const { userId, paidId } = await seed();
    const partial = await t.request('POST', api(`payments/${paidId}/refund`), {
      cookie,
      body: { amount: 10_000 },
    });
    expect(partial.statusCode, partial.body).toBe(202);
    const first = json<{ refund: { id: string; amount: number; admin_email: string } }>(
      partial,
    ).refund;
    expect(first).toMatchObject({
      amount: 10_000,
      status: 'pending',
      reason: 'admin',
      admin_email: admin.email,
    });

    const tooMuch = await t.request('POST', api(`payments/${paidId}/refund`), {
      cookie,
      body: { amount: 40_000 },
    });
    expect(tooMuch.statusCode).toBe(409);

    const rest = await t.request('POST', api(`payments/${paidId}/refund`), { cookie, body: {} });
    expect(rest.statusCode).toBe(202);
    expect(json<{ refund: { amount: number } }>(rest).refund.amount).toBe(39_900);

    const queued = (await t.queued(JOB_QUEUES.billingRefund)) as { refund_id: string }[];
    expect(queued.map((job) => job.refund_id)).toContain(first.id);
    const entries = await auditOf(t.db, { entity: 'payments', entityId: paidId });
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ action: 'refund', diff: { amount: 10_000 } });

    const billing = json<AdminUserBilling>(
      await t.request('GET', api(`users/${userId}/billing`), { cookie }),
    );
    expect(billing.payments.find((payment) => payment.id === paidId)?.refundable).toBe(0);
    // Всё уже в возврате — больше нельзя.
    expect(
      (await t.request('POST', api(`payments/${paidId}/refund`), { cookie, body: {} })).statusCode,
    ).toBe(409);
  });

  it('Stars — только целиком: часть — 409, вся сумма — возврат; второй — 409', async () => {
    const { userId } = await seed();
    const stars = await t.db
      .insertInto('payments')
      .values({
        user_id: userId,
        provider: 'stars',
        provider_payment_id: `stx-${userId}`,
        kind: 'initial',
        amount: 299,
        currency: 'XTR',
        status: 'succeeded',
        paid_at: new Date('2026-09-29T12:00:00Z'),
        processed_at: new Date('2026-09-29T12:00:00Z'),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const before = json<AdminUserBilling>(
      await t.request('GET', api(`users/${userId}/billing`), { cookie }),
    );
    expect(before.payments.find((payment) => payment.id === stars.id)?.refundable).toBe(299);
    const part = await t.request('POST', api(`payments/${stars.id}/refund`), {
      cookie,
      body: { amount: 100 },
    });
    expect(part.statusCode).toBe(409);
    const whole = await t.request('POST', api(`payments/${stars.id}/refund`), {
      cookie,
      body: {},
    });
    expect(whole.statusCode, whole.body).toBe(202);
    expect(json<{ refund: { amount: number } }>(whole).refund.amount).toBe(299);
    expect(
      (await t.request('POST', api(`payments/${stars.id}/refund`), { cookie, body: {} }))
        .statusCode,
    ).toBe(409);
  });

  it('неоплаченный — 409, нет платежа — 404, модератору — 403', async () => {
    const { paidId, canceledId } = await seed();
    expect(
      (await t.request('POST', api(`payments/${canceledId}/refund`), { cookie, body: {} }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await t.request('POST', api('payments/0190aaaa-0000-7000-8000-000000000000/refund'), {
          cookie,
          body: {},
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await t.request('POST', api(`payments/${paidId}/refund`), {
          cookie: moderatorCookie,
          body: {},
        })
      ).statusCode,
    ).toBe(403);
  });
});
