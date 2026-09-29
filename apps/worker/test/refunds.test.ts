import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import {
  createYooKassaClient,
  DEFAULT_RECEIPT_SETTINGS,
  toRemotePayment,
  type YooKassaClient,
  yookassaProvider,
} from '@tema/yookassa';
import { createFakeYooKassa, type FakeYooKassa } from '@tema/yookassa/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyPayment } from '../src/billing/apply-payment.ts';
import {
  handleRefundEvent,
  type RefundContext,
  type RefundEventContext,
  runRefund,
} from '../src/billing/refunds.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// Возвраты (PLAN §8.3 п. 8–9; §18 п. 5 «Возврат → доступ пересчитан»; этап 5.2) на настоящем
// PostgreSQL и подменном сервере ЮKassa.

const DAY = 86_400_000;
let testDb: TestDatabase;
let fake: FakeYooKassa;
let client: YooKassaClient;
let now = new Date();

const sent: { name: string; data: Record<string, unknown> }[] = [];
const boss: PgBossSender = {
  async send(name, data) {
    sent.push({ name, data: data as Record<string, unknown> });
    return randomUUID();
  },
};

function ctx(): RefundContext & RefundEventContext & { channelEnabled: boolean } {
  return {
    db: testDb.db,
    boss,
    logger: silentLogger,
    now: () => now,
    providers: { yookassa: yookassaProvider({ client, receipt: DEFAULT_RECEIPT_SETTINGS }) },
    client,
    channelEnabled: true,
  };
}

beforeAll(async () => {
  [testDb, fake] = await Promise.all([createTestDatabase(), createFakeYooKassa()]);
  client = createYooKassaClient({
    shopId: fake.shopId,
    secretKey: fake.secretKey,
    apiUrl: fake.apiUrl,
    retries: 0,
  });
});

afterAll(async () => {
  await Promise.all([testDb?.destroy(), fake?.close()]);
});

beforeEach(() => {
  sent.length = 0;
  now = new Date();
});

/** Оплаченная первая оплата: платёж в ЮKassa, строка и подписка — через applyPayment. */
async function paidUser(values: { readonly email?: string } = {}) {
  const user = await createTestUser(testDb.db);
  await testDb.db
    .updateTable('users')
    .set({ email: values.email ?? 'buyer@example.com' })
    .where('id', '=', user.userId)
    .execute();
  const row = await testDb.db
    .insertInto('payments')
    .values({
      user_id: user.userId,
      provider: 'yookassa',
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'creating',
      idempotence_key: `bot-${randomUUID()}`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const created = await client.createPayment(
    {
      amount: { value: '499.00', currency: 'RUB' },
      capture: true,
      metadata: { payment_row_id: row.id, kind: 'initial', period_no: '1' },
      save_payment_method: true,
      confirmation: { type: 'redirect', return_url: 'https://t.me/tema_bot' },
    },
    `key-${row.id}`,
  );
  const paid = fake.succeed(created.id);
  await applyPayment(ctx(), toRemotePayment(paid));
  sent.length = 0;
  return { ...user, paymentId: row.id, providerPaymentId: created.id };
}

async function insertRefund(
  paymentId: string,
  amount: number,
  reason: 'admin' | 'duplicate' = 'duplicate',
) {
  const admin =
    reason === 'admin'
      ? await testDb.db
          .insertInto('admin_users')
          .values({
            email: `admin-${randomUUID()}@example.com`,
            password_hash: '$argon2id$v=19$x',
            totp_secret: 'X',
            role: 'admin',
          })
          .returning('id')
          .executeTakeFirstOrThrow()
      : null;
  const row = await testDb.db
    .insertInto('refunds')
    .values({
      payment_id: paymentId,
      amount,
      reason,
      admin_id: admin?.id ?? null,
      idempotence_key: `refund-${randomUUID()}`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function stateOf(userId: string) {
  const [user, subscription] = await Promise.all([
    testDb.db
      .selectFrom('users')
      .select('access_state')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow(),
    testDb.db
      .selectFrom('subscriptions')
      .selectAll()
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow(),
  ]);
  return { accessState: user.access_state, subscription };
}

describe('billing.refund', () => {
  it('полный возврат оплаты за период: откат к началу периода, автопродление выключено, доступ закрыт — B4 и удаление из канала', async () => {
    const user = await paidUser();
    const before = await stateOf(user.userId);
    expect(before.accessState).toBe('paid');
    const refundId = await insertRefund(user.paymentId, 49_900, 'admin');

    expect(await runRefund(ctx(), { refund_id: refundId })).toEqual({
      status: 'succeeded',
      refundId,
    });
    const refund = await testDb.db
      .selectFrom('refunds')
      .selectAll()
      .where('id', '=', refundId)
      .executeTakeFirstOrThrow();
    expect(refund.status).toBe('succeeded');
    expect(fake.refunds.get(refund.provider_refund_id ?? '')?.payment_id).toBe(
      user.providerPaymentId,
    );
    // Чек возврата — на email покупателя (54-ФЗ).
    expect(fake.requests.at(-1)?.body).toMatchObject({
      payment_id: user.providerPaymentId,
      amount: { value: '499.00', currency: 'RUB' },
      receipt: { customer: { email: 'buyer@example.com' } },
    });
    const payment = await testDb.db
      .selectFrom('payments')
      .select(['status', 'period_start'])
      .where('id', '=', user.paymentId)
      .executeTakeFirstOrThrow();
    expect(payment.status).toBe('refunded');
    const after = await stateOf(user.userId);
    expect(after.subscription).toMatchObject({
      status: 'expired',
      auto_renew: false,
      next_charge_at: null,
      current_period_end: payment.period_start,
    });
    expect(after.accessState).toBe('inactive');
    expect(sent.map((job) => [job.name, job.data.kind ?? null])).toEqual([
      [JOB_QUEUES.outboxDispatch, 'b4'],
      [JOB_QUEUES.channelKick, null],
    ]);
    // Повтор задачи — строка уже не pending.
    expect(await runRefund(ctx(), { refund_id: refundId })).toEqual({
      status: 'skipped',
      reason: 'not_pending',
    });
  });

  it('частичный возврат — без отката периода и без смены доступа', async () => {
    const user = await paidUser();
    const refundId = await insertRefund(user.paymentId, 10_000, 'admin');
    expect(await runRefund(ctx(), { refund_id: refundId })).toMatchObject({ status: 'succeeded' });
    const after = await stateOf(user.userId);
    expect(after.accessState).toBe('paid');
    expect(after.subscription).toMatchObject({ status: 'active', auto_renew: true });
    const payment = await testDb.db
      .selectFrom('payments')
      .select('status')
      .where('id', '=', user.paymentId)
      .executeTakeFirstOrThrow();
    expect(payment.status).toBe('succeeded');
  });

  it('дубль: возврат без отката — подписка и доступ по первой оплате остаются', async () => {
    const user = await paidUser();
    // Второй платёж той же цепочки — дубль (§8.3 п. 8).
    const second = await testDb.db
      .insertInto('payments')
      .values({
        user_id: user.userId,
        provider: 'yookassa',
        kind: 'initial',
        amount: 49_900,
        currency: 'RUB',
        status: 'pending',
        idempotence_key: `bot-${randomUUID()}`,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await testDb.db
      .updateTable('payments')
      .set({ superseded_by: second.id })
      .where('id', '=', user.paymentId)
      .execute();
    const remote = await client.createPayment(
      {
        amount: { value: '499.00', currency: 'RUB' },
        capture: true,
        metadata: { payment_row_id: second.id, kind: 'initial', period_no: '1' },
        confirmation: { type: 'redirect', return_url: 'https://t.me/tema_bot' },
      },
      `key-${second.id}`,
    );
    const outcome = await applyPayment(ctx(), toRemotePayment(fake.succeed(remote.id)));
    expect(outcome).toMatchObject({ status: 'duplicate', refundQueued: true });
    const job = sent.find((item) => item.name === JOB_QUEUES.billingRefund);
    expect(job).toBeDefined();

    expect(await runRefund(ctx(), job?.data)).toMatchObject({ status: 'succeeded' });
    const payment = await testDb.db
      .selectFrom('payments')
      .select('status')
      .where('id', '=', second.id)
      .executeTakeFirstOrThrow();
    expect(payment.status).toBe('duplicate');
    const after = await stateOf(user.userId);
    expect(after.accessState).toBe('paid');
    expect(after.subscription.status).toBe('active');
  });

  it('ЮKassa отказала — возврат canceled; временный сбой — повтор; провайдер не настроен — повтор', async () => {
    const user = await paidUser();
    const rejected = await insertRefund(user.paymentId, 49_900);
    fake.failNext({ status: 400, code: 'invalid_request' });
    expect(await runRefund(ctx(), { refund_id: rejected })).toEqual({
      status: 'rejected',
      code: 'invalid_request',
    });
    const retry = await insertRefund(user.paymentId, 49_900);
    fake.failNext({ status: 500 });
    await expect(runRefund(ctx(), { refund_id: retry })).rejects.toMatchObject({ retriable: true });

    const stars = await testDb.db
      .insertInto('payments')
      .values({
        user_id: user.userId,
        provider: 'stars',
        kind: 'initial',
        amount: 299,
        currency: 'XTR',
        status: 'succeeded',
        provider_payment_id: `stx-${randomUUID()}`,
        paid_at: now,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    // Bot API нет в этом процессе — задача упадёт и повторится (ключи могли ещё не дойти).
    const starsRefund = await insertRefund(stars.id, 299);
    await expect(runRefund(ctx(), { refund_id: starsRefund })).rejects.toThrow(
      'провайдер stars не настроен',
    );
  });
});

describe('refund.succeeded мимо нас', () => {
  it('возврат из кабинета ЮKassa — строка external, откат и пересчёт; повтор уведомления — без изменений', async () => {
    const user = await paidUser();
    const remote = await client.createRefund(
      { payment_id: user.providerPaymentId, amount: { value: '499.00', currency: 'RUB' } },
      `cabinet-${user.paymentId}`,
    );
    await handleRefundEvent(ctx(), remote.id);
    const refunds = await testDb.db
      .selectFrom('refunds')
      .select(['reason', 'status', 'amount', 'provider_refund_id'])
      .where('payment_id', '=', user.paymentId)
      .execute();
    expect(refunds).toEqual([
      { reason: 'external', status: 'succeeded', amount: 49_900, provider_refund_id: remote.id },
    ]);
    expect((await stateOf(user.userId)).accessState).toBe('inactive');

    sent.length = 0;
    await handleRefundEvent(ctx(), remote.id);
    expect(sent).toEqual([]);
  });

  it('возврат более раннего периода — подписка короче на период, остаётся активной', async () => {
    const user = await paidUser();
    // Второй оплаченный период: конец подписки дальше, возврат первого — период короче.
    const subscription = (await stateOf(user.userId)).subscription;
    await testDb.db
      .updateTable('subscriptions')
      .set({ current_period_end: new Date(subscription.current_period_end.getTime() + 30 * DAY) })
      .where('id', '=', subscription.id)
      .execute();
    const refundId = await insertRefund(user.paymentId, 49_900, 'admin');
    await runRefund(ctx(), { refund_id: refundId });
    const after = await stateOf(user.userId);
    expect(after.subscription).toMatchObject({
      status: 'active',
      auto_renew: false,
      current_period_end: subscription.current_period_end,
    });
    expect(after.accessState).toBe('paid');
  });
});
