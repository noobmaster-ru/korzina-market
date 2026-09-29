import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { RENEWAL_GRACE_MS } from '@tema/domain';
import {
  createYooKassaClient,
  DEFAULT_RECEIPT_SETTINGS,
  type YooKassaClient,
  yookassaProvider,
} from '@tema/yookassa';
import { createFakeYooKassa, type FakeYooKassa } from '@tema/yookassa/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chargeSubscription, runChargeDue } from '../src/billing/charge.ts';
import type { YooKassaWorkerContext } from '../src/billing/yookassa.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// Автосписания (PLAN §8.3 «Автопродление», §19 п. 6, §18 п. 5; этап 5.3) на настоящем
// PostgreSQL и подменном сервере ЮKassa.

const DAY = 86_400_000;
const END = new Date('2026-10-29T12:00:00Z');
let testDb: TestDatabase;
let fake: FakeYooKassa;
let client: YooKassaClient;
let now = END;

const sent: { name: string; data: Record<string, unknown> }[] = [];
const boss: PgBossSender = {
  async send(name, data) {
    sent.push({ name, data: data as Record<string, unknown> });
    return randomUUID();
  },
};

function ctx(): YooKassaWorkerContext {
  return {
    db: testDb.db,
    boss,
    logger: silentLogger,
    now: () => now,
    channelEnabled: true,
    provider: yookassaProvider({ client, receipt: DEFAULT_RECEIPT_SETTINGS }),
    client,
    returnUrl: 'https://t.me/tema_bot',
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
  now = new Date(END.getTime() + 60_000);
  fake.setAutopayOutcome('succeeded');
});

/** Подписка ЮKassa с автопродлением, период кончился — пора списывать. */
async function dueSubscription(values: Record<string, unknown> = {}, methodStatus = 'active') {
  const user = await createTestUser(testDb.db);
  await testDb.db
    .updateTable('users')
    .set({ email: 'buyer@example.com', access_state: 'paid' })
    .where('id', '=', user.userId)
    .execute();
  const plan = await testDb.db
    .selectFrom('plans')
    .select('id')
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
  const method = await testDb.db
    .insertInto('payment_methods')
    .values({
      user_id: user.userId,
      provider_pm_id: `pm-${randomUUID()}`,
      type: 'bank_card',
      status: methodStatus as never,
      revoked_at: methodStatus === 'revoked_by_user' ? END : null,
    })
    .returning(['id', 'provider_pm_id'])
    .executeTakeFirstOrThrow();
  const sub = await testDb.db
    .insertInto('subscriptions')
    .values({
      user_id: user.userId,
      plan_id: plan.id,
      provider: 'yookassa',
      auto_renew: true,
      current_period_start: new Date(END.getTime() - 30 * DAY),
      current_period_end: END,
      next_charge_at: END,
      payment_method_id: method.id,
      price_amount: 49_900,
      price_currency: 'RUB',
      period_days: 30,
      ...values,
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return { ...user, subscriptionId: sub.id, methodId: method.id, pmId: method.provider_pm_id };
}

async function subscription(id: string) {
  return testDb.db
    .selectFrom('subscriptions')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

async function renewals(subscriptionId: string) {
  return testDb.db
    .selectFrom('payments')
    .selectAll()
    .where('subscription_id', '=', subscriptionId)
    .where('kind', '=', 'renewal')
    .orderBy('created_at')
    .execute();
}

async function accessState(userId: string) {
  const row = await testDb.db
    .selectFrom('users')
    .select('access_state')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return row.access_state;
}

describe('billing.charge_due', () => {
  it('списание по сохранённому способу: следующий период с конца текущего, без сообщений', async () => {
    const due = await dueSubscription();
    const outcome = await chargeSubscription(ctx(), due.subscriptionId);
    expect(outcome).toMatchObject({ status: 'charged', remote: 'succeeded' });
    const [payment] = await renewals(due.subscriptionId);
    expect(payment).toMatchObject({
      status: 'succeeded',
      amount: 49_900,
      idempotence_key: `renew-${due.subscriptionId}-2-0`,
      period_no: 2,
      period_start: END,
      period_end: new Date(END.getTime() + 30 * DAY),
    });
    expect(fake.requests.at(-1)?.body).toMatchObject({
      payment_method_id: due.pmId,
      capture: true,
      metadata: {
        payment_row_id: payment?.id,
        subscription_id: due.subscriptionId,
        kind: 'renewal',
        period_no: '2',
      },
      receipt: { customer: { email: 'buyer@example.com' } },
    });
    expect(await subscription(due.subscriptionId)).toMatchObject({
      status: 'active',
      auto_renew: true,
      period_no: 2,
      current_period_end: new Date(END.getTime() + 30 * DAY),
      next_charge_at: new Date(END.getTime() + 30 * DAY),
    });
    expect(sent).toEqual([]);
    // Повтор задачи — уже не пора.
    expect(await chargeSubscription(ctx(), due.subscriptionId)).toEqual({ status: 'skipped' });
  });

  it('мягкий отказ: past_due, B8 с датой D+1, доступ сохраняется; повтор D+1 с новым ключом — продлено', async () => {
    const due = await dueSubscription();
    fake.setAutopayOutcome({ reason: 'insufficient_funds' });
    await chargeSubscription(ctx(), due.subscriptionId);
    const dayLater = new Date(END.getTime() + DAY);
    expect(await subscription(due.subscriptionId)).toMatchObject({
      status: 'past_due',
      dunning_attempt: 1,
      next_charge_at: dayLater,
      grace_until: new Date(END.getTime() + 5 * DAY + RENEWAL_GRACE_MS),
    });
    const [failed] = await renewals(due.subscriptionId);
    expect(failed).toMatchObject({ status: 'canceled', cancellation_reason: 'insufficient_funds' });
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: due.userId,
          kind: 'b8',
          priority: 'transactional',
          notification: { kind: 'b8', ref: failed?.id },
          b8: { outcome: 'retry', next_charge_at: dayLater.toISOString() },
        },
      },
    ]);
    expect(await accessState(due.userId)).toBe('past_due');

    // Раньше срока — не списываем.
    expect(await chargeSubscription(ctx(), due.subscriptionId)).toEqual({ status: 'skipped' });
    now = new Date(dayLater.getTime() + 60_000);
    fake.setAutopayOutcome('succeeded');
    expect(await chargeSubscription(ctx(), due.subscriptionId)).toMatchObject({
      status: 'charged',
    });
    const payments = await renewals(due.subscriptionId);
    expect(payments.map((payment) => payment.idempotence_key)).toEqual([
      `renew-${due.subscriptionId}-2-0`,
      `renew-${due.subscriptionId}-2-1`,
    ]);
    expect(await subscription(due.subscriptionId)).toMatchObject({
      status: 'active',
      dunning_attempt: 0,
      grace_until: null,
      current_period_start: now,
    });
    expect(await accessState(due.userId)).toBe('paid');
  });

  it('жёсткий отказ: способ оплаты invalid, подписка истекла, B8 с кнопками оплаты вместо B4, удаление из канала', async () => {
    const due = await dueSubscription();
    fake.setAutopayOutcome({ reason: 'card_expired', party: 'issuer' });
    await chargeSubscription(ctx(), due.subscriptionId);
    expect(await subscription(due.subscriptionId)).toMatchObject({
      status: 'expired',
      auto_renew: false,
      next_charge_at: null,
      dunning_attempt: 1,
    });
    const method = await testDb.db
      .selectFrom('payment_methods')
      .select('status')
      .where('id', '=', due.methodId)
      .executeTakeFirstOrThrow();
    expect(method.status).toBe('invalid');
    expect(sent.map((job) => [job.name, job.data.kind ?? null, job.data.b8 ?? null])).toEqual([
      [JOB_QUEUES.outboxDispatch, 'b8', { outcome: 'stopped' }],
      [JOB_QUEUES.channelKick, null, null],
    ]);
    expect(await accessState(due.userId)).toBe('inactive');
  });

  it('попытки кончились — стоп, как при жёстком отказе; internal_timeout — повтор через 5 минут без сообщения', async () => {
    const last = await dueSubscription({
      status: 'past_due',
      dunning_attempt: 3,
      grace_until: new Date(END.getTime() + 6 * DAY),
      next_charge_at: new Date(END.getTime() + 5 * DAY),
    });
    now = new Date(END.getTime() + 5 * DAY + 60_000);
    fake.setAutopayOutcome({ reason: 'insufficient_funds' });
    await chargeSubscription(ctx(), last.subscriptionId);
    expect(await subscription(last.subscriptionId)).toMatchObject({
      status: 'expired',
      dunning_attempt: 4,
    });
    expect(sent.find((job) => job.data.kind === 'b8')?.data.b8).toEqual({ outcome: 'stopped' });

    sent.length = 0;
    now = new Date(END.getTime() + 60_000);
    const timeout = await dueSubscription();
    fake.setAutopayOutcome({ reason: 'internal_timeout', party: 'yoo_money' });
    await chargeSubscription(ctx(), timeout.subscriptionId);
    expect(await subscription(timeout.subscriptionId)).toMatchObject({
      status: 'past_due',
      dunning_attempt: 1,
      next_charge_at: new Date(now.getTime() + 5 * 60_000),
    });
    expect(sent.filter((job) => job.data.kind === 'b8')).toEqual([]);
  });

  it('отказ от автосписаний (376-ФЗ) — не списываем, автопродление выключено; временный сбой — строка ждёт того же ключа', async () => {
    const revoked = await dueSubscription({}, 'revoked_by_user');
    expect(await chargeSubscription(ctx(), revoked.subscriptionId)).toEqual({ status: 'skipped' });
    expect(await subscription(revoked.subscriptionId)).toMatchObject({
      auto_renew: false,
      next_charge_at: null,
    });
    expect(await renewals(revoked.subscriptionId)).toEqual([]);

    const flaky = await dueSubscription();
    fake.failNext({ status: 500 });
    await expect(chargeSubscription(ctx(), flaky.subscriptionId)).rejects.toMatchObject({
      retriable: true,
    });
    const [waiting] = await renewals(flaky.subscriptionId);
    expect(waiting?.status).toBe('creating');
    expect(await chargeSubscription(ctx(), flaky.subscriptionId)).toMatchObject({
      status: 'charged',
    });
    const keys = fake.requests.slice(-2).map((request) => request.idempotenceKey);
    expect(keys).toEqual([waiting?.idempotence_key, waiting?.idempotence_key]);
  });

  it('обход: только подписки ЮKassa с автопродлением, которым пора', async () => {
    const due = await dueSubscription();
    const later = await dueSubscription({ next_charge_at: new Date(END.getTime() + DAY) });
    const result = await runChargeDue(ctx());
    expect(result.charged).toBeGreaterThanOrEqual(1);
    expect(await renewals(due.subscriptionId)).toHaveLength(1);
    expect(await renewals(later.subscriptionId)).toEqual([]);
  });
});
