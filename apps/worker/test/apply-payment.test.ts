import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import type { RemotePayment } from '@tema/platform';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type ApplyPaymentContext, applyPayment } from '../src/billing/apply-payment.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// applyPayment (PLAN §8.3 п. 5, 8; §8.1 «Конфликт провайдеров»; §18 п. 5; этап 5.1) на
// настоящем PostgreSQL. pg-boss подменён записью задач: сообщения (outbox) и канал.

const NOW = new Date('2026-09-29T12:00:00Z');
const DAY = 86_400_000;
const plusDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);

let testDb: TestDatabase;
let planId: string;

interface SentJob {
  readonly name: string;
  readonly data: Record<string, unknown>;
}
const sent: SentJob[] = [];
const boss: PgBossSender = {
  async send(name, data) {
    sent.push({ name, data: data as Record<string, unknown> });
    return randomUUID();
  },
};

function ctx(values: Partial<ApplyPaymentContext> = {}): ApplyPaymentContext {
  return {
    db: testDb.db,
    boss,
    logger: silentLogger,
    now: () => NOW,
    channelEnabled: true,
    ...values,
  };
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  const plan = await testDb.db
    .selectFrom('plans')
    .select('id')
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
  planId = plan.id;
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(async () => {
  sent.length = 0;
  await testDb.db.updateTable('app_settings').set({ duplicate_policy: 'refund' }).execute();
});

async function insertPayment(userId: string, values: Record<string, unknown> = {}) {
  const row = await testDb.db
    .insertInto('payments')
    .values({
      user_id: userId,
      provider: 'yookassa',
      kind: 'initial',
      amount: 49900,
      currency: 'RUB',
      idempotence_key: randomUUID(),
      status: 'pending',
      ...values,
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertMethod(userId: string, status = 'active') {
  const row = await testDb.db
    .insertInto('payment_methods')
    .values({
      user_id: userId,
      provider_pm_id: `pm-${randomUUID()}`,
      type: 'bank_card',
      status: status as never,
      revoked_at: status === 'revoked_by_user' ? NOW : null,
    })
    .returning(['id', 'provider_pm_id'])
    .executeTakeFirstOrThrow();
  return row;
}

async function insertSubscription(userId: string, values: Record<string, unknown> = {}) {
  const row = await testDb.db
    .insertInto('subscriptions')
    .values({
      user_id: userId,
      plan_id: planId,
      provider: 'yookassa',
      auto_renew: false,
      current_period_start: plusDays(NOW, -20),
      current_period_end: plusDays(NOW, 10),
      price_amount: 49900,
      price_currency: 'RUB',
      period_days: 30,
      ...values,
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

function remote(paymentRowId: string | null, values: Partial<RemotePayment> = {}): RemotePayment {
  return {
    provider: 'yookassa',
    providerPaymentId: `yk-${paymentRowId ?? randomUUID()}`,
    status: 'succeeded',
    amount: { amount: 49900, currency: 'RUB' },
    paymentRowId,
    paidAt: new Date('2026-09-29T11:59:30Z'),
    savedPaymentMethod: {
      id: `pm-card-${paymentRowId ?? 'x'}`,
      type: 'bank_card',
      cardFirst6: '555555',
      cardLast4: '4477',
      cardType: 'MasterCard',
      expiryMonth: 12,
      expiryYear: 2030,
    },
    cancellation: null,
    periodEnd: null,
    raw: { id: `yk-${paymentRowId}`, status: 'succeeded' },
    ...values,
  };
}

async function paymentOf(id: string) {
  return testDb.db
    .selectFrom('payments')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

async function subscriptionsOf(userId: string) {
  return testDb.db
    .selectFrom('subscriptions')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

async function accessStateOf(userId: string) {
  const row = await testDb.db
    .selectFrom('users')
    .select(['access_state', 'access_state_changed_at'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return row;
}

describe('первая оплата', () => {
  it('новая подписка с автопродлением, способ оплаты с маской, доступ и B6 через канал; повтор — без изменений', async () => {
    const user = await createTestUser(testDb.db);
    // Вебхук раньше ответа API (§18 п. 5): строка ещё `creating`, id провайдера неизвестен.
    const paymentId = await insertPayment(user.userId, { status: 'creating' });
    const outcome = await applyPayment(ctx(), remote(paymentId));
    const [subscription] = await subscriptionsOf(user.userId);
    expect(outcome).toEqual({
      status: 'applied',
      paymentId,
      subscriptionId: subscription?.id,
      decision: 'create',
      accessState: 'paid',
      cancelAtProvider: false,
    });
    const method = await testDb.db
      .selectFrom('payment_methods')
      .selectAll()
      .where('user_id', '=', user.userId)
      .executeTakeFirstOrThrow();
    expect(method).toMatchObject({
      provider_pm_id: `pm-card-${paymentId}`,
      card_first6: '555555',
      card_last4: '4477',
      card_type: 'MasterCard',
      expiry_month: 12,
      expiry_year: 2030,
      status: 'active',
    });
    expect(subscription).toMatchObject({
      provider: 'yookassa',
      status: 'active',
      auto_renew: true,
      current_period_start: NOW,
      current_period_end: plusDays(NOW, 30),
      next_charge_at: plusDays(NOW, 30),
      payment_method_id: method.id,
      price_amount: 49900,
      price_currency: 'RUB',
      period_days: 30,
      period_no: 1,
    });
    expect(await paymentOf(paymentId)).toMatchObject({
      status: 'succeeded',
      provider_payment_id: `yk-${paymentId}`,
      paid_at: new Date('2026-09-29T11:59:30Z'),
      processed_at: NOW,
      subscription_id: subscription?.id,
      period_no: 1,
      period_start: NOW,
      period_end: plusDays(NOW, 30),
      payment_method_id: method.id,
      raw: { id: `yk-${paymentId}`, status: 'succeeded' },
    });
    expect(await accessStateOf(user.userId)).toEqual({
      access_state: 'paid',
      access_state_changed_at: NOW,
    });
    // B6 со ссылкой внутри — задача канала; отдельного сообщения здесь нет.
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.channelInvite,
        data: { user_id: user.userId, b6_payment_id: paymentId },
      },
    ]);

    // Повтор (вебхук пришёл дважды, сверка, запоздалый ответ API) — ничего не меняет.
    expect(await applyPayment(ctx(), remote(paymentId))).toEqual({
      status: 'unchanged',
      paymentId,
    });
    expect(await applyPayment(ctx(), remote(paymentId, { status: 'pending' }))).toEqual({
      status: 'unchanged',
      paymentId,
    });
    expect(await subscriptionsOf(user.userId)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('канал не задан — B6 без ссылки в outbox и ссылка ждёт в очереди канала', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId);
    await applyPayment(ctx({ channelEnabled: false }), remote(paymentId));
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'b6',
          priority: 'transactional',
          notification: { kind: 'b6', ref: paymentId },
        },
      },
      { name: JOB_QUEUES.channelInvite, data: { user_id: user.userId } },
    ]);
  });

  it('ожидание, затем оплата: pending запоминает id провайдера; найти можно и по нему', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId, { status: 'creating' });
    expect(await applyPayment(ctx(), remote(paymentId, { status: 'pending' }))).toEqual({
      status: 'pending',
      paymentId,
    });
    expect(await paymentOf(paymentId)).toMatchObject({
      status: 'pending',
      provider_payment_id: `yk-${paymentId}`,
      processed_at: null,
    });
    // Без metadata (сверка по списку ЮKassa) — по id провайдера.
    expect(
      await applyPayment(ctx(), remote(null, { providerPaymentId: `yk-${paymentId}` })),
    ).toMatchObject({
      status: 'applied',
      paymentId,
    });
  });

  it('отмена: причина и окончательный исход; повтор — без изменений', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId);
    const canceled = remote(paymentId, {
      status: 'canceled',
      paidAt: null,
      savedPaymentMethod: null,
      cancellation: { party: 'yoo_money', reason: 'expired_on_confirmation' },
    });
    expect(await applyPayment(ctx(), canceled)).toEqual({ status: 'canceled', paymentId });
    expect(await paymentOf(paymentId)).toMatchObject({
      status: 'canceled',
      cancellation_party: 'yoo_money',
      cancellation_reason: 'expired_on_confirmation',
      processed_at: NOW,
    });
    expect(await applyPayment(ctx(), canceled)).toEqual({ status: 'unchanged', paymentId });
    expect(await accessStateOf(user.userId)).toMatchObject({ access_state: 'inactive' });
    expect(sent).toEqual([]);
  });

  it('способ оплаты не сохранился — подписка без автопродления и без даты списания', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId);
    await applyPayment(ctx(), remote(paymentId, { savedPaymentMethod: null }));
    expect(await subscriptionsOf(user.userId)).toEqual([
      expect.objectContaining({ auto_renew: false, next_charge_at: null, payment_method_id: null }),
    ]);
  });

  it('оплата в триале: период начинается сразу, остаток триала сгорает; ссылки нет — человек уже в канале', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: plusDays(NOW, 5) });
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'trial' })
      .where('id', '=', user.userId)
      .execute();
    const paymentId = await insertPayment(user.userId);
    await applyPayment(ctx({ channelEnabled: false }), remote(paymentId));
    expect(await accessStateOf(user.userId)).toMatchObject({ access_state: 'paid' });
    expect((await subscriptionsOf(user.userId))[0]).toMatchObject({
      current_period_start: NOW,
      current_period_end: plusDays(NOW, 30),
    });
    // Доступ уже был: B6 без ссылки, выдачи ссылки нет.
    expect(sent.map((job) => job.name)).toEqual([JOB_QUEUES.outboxDispatch]);
  });
});

describe('дубли (§8.3 п. 8)', () => {
  it('оплачены обе ссылки цепочки «Обновить ссылку» — второй платёж дубль: период не продлён, возврат поставлен', async () => {
    const user = await createTestUser(testDb.db);
    const newer = await insertPayment(user.userId);
    const older = await insertPayment(user.userId, { superseded_by: newer });
    await applyPayment(ctx(), remote(newer));
    const [before] = await subscriptionsOf(user.userId);
    sent.length = 0;

    expect(await applyPayment(ctx(), remote(older))).toEqual({
      status: 'duplicate',
      paymentId: older,
      refundQueued: true,
    });
    expect(await paymentOf(older)).toMatchObject({
      status: 'duplicate',
      paid_at: new Date('2026-09-29T11:59:30Z'),
      processed_at: NOW,
      subscription_id: null,
    });
    expect(
      await testDb.db
        .selectFrom('refunds')
        .select(['payment_id', 'amount', 'status', 'reason', 'idempotence_key'])
        .where('payment_id', '=', older)
        .execute(),
    ).toEqual([
      {
        payment_id: older,
        amount: 49900,
        status: 'pending',
        reason: 'duplicate',
        idempotence_key: `refund-${older}`,
      },
    ]);
    expect(await subscriptionsOf(user.userId)).toEqual([before]);
    // Возврат — задачей в той же транзакции (src/billing/refunds.ts).
    const refundRow = await testDb.db
      .selectFrom('refunds')
      .select('id')
      .where('payment_id', '=', older)
      .executeTakeFirstOrThrow();
    expect(sent).toEqual([{ name: JOB_QUEUES.billingRefund, data: { refund_id: refundRow.id } }]);
  });

  it('первая оплата при подписке с автопродлением — дубль; политика extend — +период без автопродления', async () => {
    const user = await createTestUser(testDb.db);
    const method = await insertMethod(user.userId);
    const end = plusDays(NOW, 10);
    await insertSubscription(user.userId, {
      auto_renew: true,
      payment_method_id: method.id,
      next_charge_at: end,
    });
    const duplicate = await insertPayment(user.userId);
    expect(await applyPayment(ctx(), remote(duplicate))).toMatchObject({ status: 'duplicate' });

    await testDb.db.updateTable('app_settings').set({ duplicate_policy: 'extend' }).execute();
    const extra = await insertPayment(user.userId);
    expect(await applyPayment(ctx({ channelEnabled: false }), remote(extra))).toMatchObject({
      status: 'applied',
      decision: 'create',
    });
    const subscriptions = await subscriptionsOf(user.userId);
    expect(subscriptions).toHaveLength(2);
    expect(subscriptions[1]).toMatchObject({
      auto_renew: false,
      next_charge_at: null,
      current_period_start: end,
      current_period_end: plusDays(end, 30),
    });
  });
});

describe('продление и повторное оформление', () => {
  it('после «Отменить подписку» — та же подписка: период с конца текущего, автопродление с новым способом', async () => {
    const user = await createTestUser(testDb.db);
    const oldMethod = await insertMethod(user.userId, 'revoked_by_user');
    const end = plusDays(NOW, 10);
    const subscriptionId = await insertSubscription(user.userId, {
      payment_method_id: oldMethod.id,
      price_amount: 39900,
    });
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'paid' })
      .where('id', '=', user.userId)
      .execute();
    const paymentId = await insertPayment(user.userId);
    expect(await applyPayment(ctx({ channelEnabled: false }), remote(paymentId))).toMatchObject({
      status: 'applied',
      subscriptionId,
      decision: 'extend',
    });
    const [subscription] = await subscriptionsOf(user.userId);
    expect(subscription).toMatchObject({
      id: subscriptionId,
      auto_renew: true,
      current_period_start: end,
      current_period_end: plusDays(end, 30),
      next_charge_at: plusDays(end, 30),
      period_no: 2,
      price_amount: 49900,
    });
    expect(subscription?.payment_method_id).not.toBe(oldMethod.id);
    expect(await paymentOf(paymentId)).toMatchObject({ period_no: 2, period_start: end });
    // B6 — да (оплатил), ссылки — нет: доступ не прерывался.
    expect(sent.map((job) => job.data.kind ?? job.name)).toEqual(['b6']);
  });

  it('автопродление: следующий период с конца текущего, без B6 и без ссылки', async () => {
    const user = await createTestUser(testDb.db);
    const method = await insertMethod(user.userId);
    const end = plusDays(NOW, 0.5);
    const subscriptionId = await insertSubscription(user.userId, {
      auto_renew: true,
      payment_method_id: method.id,
      current_period_end: end,
      next_charge_at: end,
    });
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'paid' })
      .where('id', '=', user.userId)
      .execute();
    const paymentId = await insertPayment(user.userId, {
      kind: 'renewal',
      subscription_id: subscriptionId,
    });
    const outcome = await applyPayment(
      ctx(),
      remote(paymentId, {
        savedPaymentMethod: {
          id: method.provider_pm_id,
          type: 'bank_card',
          cardFirst6: '555555',
          cardLast4: '4477',
          cardType: 'MasterCard',
          expiryMonth: 12,
          expiryYear: 2030,
        },
      }),
    );
    expect(outcome).toMatchObject({ status: 'applied', decision: 'extend', accessState: 'paid' });
    expect((await subscriptionsOf(user.userId))[0]).toMatchObject({
      auto_renew: true,
      current_period_end: plusDays(end, 30),
      next_charge_at: plusDays(end, 30),
      payment_method_id: method.id,
      period_no: 2,
    });
    expect(sent).toEqual([]);
  });

  it('продление после истечения (запас на продление вышел): подписка оживает, доступ и ссылка — снова', async () => {
    const user = await createTestUser(testDb.db);
    const method = await insertMethod(user.userId);
    const subscriptionId = await insertSubscription(user.userId, {
      status: 'expired',
      expired_at: plusDays(NOW, -1),
      payment_method_id: method.id,
      current_period_end: plusDays(NOW, -2),
    });
    const paymentId = await insertPayment(user.userId, {
      kind: 'renewal',
      subscription_id: subscriptionId,
    });
    expect(await applyPayment(ctx(), remote(paymentId))).toMatchObject({
      status: 'applied',
      accessState: 'paid',
    });
    expect((await subscriptionsOf(user.userId))[0]).toMatchObject({
      status: 'active',
      expired_at: null,
      auto_renew: true,
      current_period_start: NOW,
    });
    expect(sent).toEqual([{ name: JOB_QUEUES.channelInvite, data: { user_id: user.userId } }]);
  });
});

describe('конфликт провайдеров (§8.1)', () => {
  it('Stars при подписке ЮKassa с автопродлением — +период без автопродления, лишнюю Stars отменить', async () => {
    const user = await createTestUser(testDb.db);
    const method = await insertMethod(user.userId);
    const end = plusDays(NOW, 10);
    await insertSubscription(user.userId, {
      auto_renew: true,
      payment_method_id: method.id,
      next_charge_at: end,
    });
    const paymentId = await insertPayment(user.userId, {
      provider: 'stars',
      amount: 299,
      currency: 'XTR',
      idempotence_key: null,
      stars_payload: `sub:${user.userId}:n1`,
    });
    const outcome = await applyPayment(
      ctx(),
      remote(paymentId, {
        provider: 'stars',
        providerPaymentId: 'stxCharge1',
        amount: { amount: 299, currency: 'XTR' },
        savedPaymentMethod: null,
        periodEnd: plusDays(NOW, 30),
      }),
    );
    expect(outcome).toMatchObject({
      status: 'applied',
      decision: 'create',
      cancelAtProvider: true,
    });
    const subscriptions = await subscriptionsOf(user.userId);
    expect(subscriptions[1]).toMatchObject({
      provider: 'stars',
      auto_renew: false,
      current_period_start: end,
      current_period_end: plusDays(end, 30),
      provider_ref: 'stxCharge1',
      invoice_payload: `sub:${user.userId}:n1`,
      price_amount: 299,
      price_currency: 'XTR',
    });
    // Подписка ЮKassa с автопродлением осталась как была.
    expect(subscriptions[0]).toMatchObject({ provider: 'yookassa', auto_renew: true });
    // Продлевать лишнюю подписку дальше будет Telegram — отмена у него в той же транзакции.
    expect(sent).toContainEqual({
      name: JOB_QUEUES.starsCancel,
      data: { subscription_id: subscriptions[1]?.id },
    });
  });

  it('первая Stars без конфликта — даты Telegram, автопродление у Telegram', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId, {
      provider: 'stars',
      amount: 299,
      currency: 'XTR',
      idempotence_key: null,
      stars_payload: `sub:${user.userId}:n2`,
    });
    await applyPayment(
      ctx(),
      remote(paymentId, {
        provider: 'stars',
        providerPaymentId: 'stxCharge2',
        amount: { amount: 299, currency: 'XTR' },
        savedPaymentMethod: null,
        periodEnd: new Date('2026-10-29T12:00:07Z'),
      }),
    );
    expect((await subscriptionsOf(user.userId))[0]).toMatchObject({
      provider: 'stars',
      auto_renew: true,
      next_charge_at: null,
      current_period_end: new Date('2026-10-29T12:00:07Z'),
    });
  });
});

describe('способ оплаты', () => {
  it('числится за другим пользователем — не привязываем, подписка без автопродления', async () => {
    const owner = await createTestUser(testDb.db);
    const foreign = await insertMethod(owner.userId);
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId);
    const base = remote(paymentId);
    const outcome = await applyPayment(
      ctx({ channelEnabled: false }),
      remote(paymentId, {
        savedPaymentMethod: {
          ...(base.savedPaymentMethod as NonNullable<RemotePayment['savedPaymentMethod']>),
          id: foreign.provider_pm_id,
        },
      }),
    );
    expect(outcome).toMatchObject({ status: 'applied', decision: 'create' });
    expect(await subscriptionsOf(user.userId)).toEqual([
      expect.objectContaining({ auto_renew: false, payment_method_id: null }),
    ]);
    expect((await paymentOf(paymentId)).payment_method_id).toBeNull();
  });
});

describe('ошибки данных — отказ без исключения и без изменений', () => {
  it('не та сумма, чужой провайдер, чужой id, нет строки, продление без подписки', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await insertPayment(user.userId, { provider_payment_id: 'yk-known' });
    const known = { providerPaymentId: 'yk-known' };
    expect(
      await applyPayment(
        ctx(),
        remote(paymentId, { ...known, amount: { amount: 100, currency: 'RUB' } }),
      ),
    ).toEqual({ status: 'rejected', reason: 'amount_mismatch', paymentId });
    expect(await applyPayment(ctx(), remote(paymentId, { ...known, provider: 'stars' }))).toEqual({
      status: 'rejected',
      reason: 'provider_mismatch',
      paymentId,
    });
    expect(await applyPayment(ctx(), remote(paymentId, { providerPaymentId: 'yk-other' }))).toEqual(
      {
        status: 'rejected',
        reason: 'payment_id_mismatch',
        paymentId,
      },
    );
    expect(await applyPayment(ctx(), remote(randomUUID()))).toEqual({
      status: 'rejected',
      reason: 'not_found',
      paymentId: null,
    });
    expect(await applyPayment(ctx(), remote('not-a-uuid'))).toMatchObject({ reason: 'not_found' });
    const orphan = await insertPayment(user.userId, { kind: 'renewal' });
    expect(await applyPayment(ctx(), remote(orphan))).toEqual({
      status: 'rejected',
      reason: 'bad_subscription',
      paymentId: orphan,
    });
    expect(await paymentOf(paymentId)).toMatchObject({ status: 'pending', processed_at: null });
    expect(await subscriptionsOf(user.userId)).toEqual([]);
    expect(sent).toEqual([]);
  });
});
