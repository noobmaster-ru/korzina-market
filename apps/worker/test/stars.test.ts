import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { starsProvider } from '@tema/telegram/bot-api';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recomputeUserAccess } from '../src/access/recompute.ts';
import { runRefund } from '../src/billing/refunds.ts';
import {
  reconcileStars,
  runStarsCancel,
  runStarsProcessEvent,
  type StarsApiContext,
  type StarsContext,
  SubscriptionNotReadyError,
} from '../src/billing/stars.ts';
import {
  createTestUser,
  defaultResult,
  type FakeBotApi,
  fakeBotApi,
  silentLogger,
} from './bot-helpers.ts';

// Telegram Stars в worker (PLAN §8.4, §8.1 «Конфликт провайдеров», §18 п. 6; этап 5.4) на
// настоящем PostgreSQL: апдейты бота из `webhook_events`, отмена продления, возврат, сверка.
// Bot API — без сети (трансформер grammY), pg-boss подменён записью задач.

const DAY = 86_400_000;
const NOW = new Date('2026-09-29T12:00:00Z');
const plusDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);
const unix = (date: Date) => Math.floor(date.getTime() / 1000);

let testDb: TestDatabase;
let telegram: FakeBotApi;
let now = NOW;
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

function ctx(): StarsContext {
  return { db: testDb.db, boss, logger: silentLogger, now: () => now, channelEnabled: true };
}

function apiCtx(): StarsApiContext {
  return { ...ctx(), provider: starsProvider(telegram.api), api: telegram.api };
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

beforeEach(() => {
  sent.length = 0;
  now = NOW;
  telegram = fakeBotApi();
});

const payloadOf = (userId: string) =>
  `sub:${userId}:${randomUUID().replaceAll('-', '').slice(0, 16)}`;

/** Резерв pre_checkout — его пишет бот (apps/bot `preCheckout`). */
async function reserve(userId: string, payload: string, createdAt = now) {
  const row = await testDb.db
    .insertInto('payments')
    .values({
      user_id: userId,
      provider: 'stars',
      kind: 'initial',
      amount: 299,
      currency: 'XTR',
      status: 'pre_checkout',
      stars_payload: payload,
      created_at: createdAt,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Апдейт бота в `webhook_events` — как `starsUpdate` в apps/bot. */
async function event(kind: string, objectId: string, payload: Record<string, unknown>) {
  const row = await testDb.db
    .insertInto('webhook_events')
    .values({
      provider: 'stars',
      event: kind,
      object_id: objectId,
      payload: JSON.stringify(payload),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

interface PaymentUpdate {
  readonly chatId: number;
  readonly payload: string;
  readonly charge: string;
  readonly expiresAt: Date;
  readonly first?: boolean;
  readonly amount?: number;
}

function successfulPayment(update: PaymentUpdate) {
  return event('successful_payment', update.charge, {
    from_id: update.chatId,
    currency: 'XTR',
    total_amount: update.amount ?? 299,
    invoice_payload: update.payload,
    telegram_payment_charge_id: update.charge,
    provider_payment_charge_id: '',
    subscription_expiration_date: unix(update.expiresAt),
    is_recurring: true,
    ...(update.first === false ? {} : { is_first_recurring: true }),
    date: unix(now),
  });
}

async function subscriptionsOf(userId: string) {
  return testDb.db
    .selectFrom('subscriptions')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .execute();
}

async function accessStateOf(userId: string) {
  const row = await testDb.db
    .selectFrom('users')
    .select('access_state')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return row.access_state;
}

/** Оплаченная подписка Stars: резерв и первая оплата через апдейт. */
async function paidStars() {
  const user = await createTestUser(testDb.db);
  const payload = payloadOf(user.userId);
  const reservation = await reserve(user.userId, payload);
  const charge = `stx-${randomUUID()}`;
  await runStarsProcessEvent(ctx(), {
    event_id: await successfulPayment({
      chatId: user.chatId,
      payload,
      charge,
      expiresAt: plusDays(now, 30),
    }),
  });
  const [subscription] = await subscriptionsOf(user.userId);
  if (subscription === undefined) throw new Error('подписка не создана');
  sent.length = 0;
  return { ...user, payload, charge, paymentId: reservation, subscriptionId: subscription.id };
}

/** Возврат из админки: строка `refunds` с автором (§11: ручные действия — в аудит). */
async function insertAdminRefund(paymentId: string) {
  const admin = await testDb.db
    .insertInto('admin_users')
    .values({
      email: `admin-${randomUUID()}@example.com`,
      password_hash: '$argon2id$v=19$x',
      totp_secret: 'X',
      role: 'admin',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const row = await testDb.db
    .insertInto('refunds')
    .values({ payment_id: paymentId, amount: 299, reason: 'admin', admin_id: admin.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertYooKassaRenewing(userId: string) {
  const method = await testDb.db
    .insertInto('payment_methods')
    .values({ user_id: userId, provider_pm_id: `pm-${randomUUID()}`, type: 'bank_card' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await testDb.db
    .insertInto('subscriptions')
    .values({
      user_id: userId,
      plan_id: planId,
      provider: 'yookassa',
      auto_renew: true,
      current_period_start: plusDays(now, -5),
      current_period_end: plusDays(now, 25),
      next_charge_at: plusDays(now, 25),
      payment_method_id: method.id,
      price_amount: 49_900,
      price_currency: 'RUB',
      period_days: 30,
    })
    .execute();
}

describe('stars.process_event: successful_payment (§8.4 п. 3)', () => {
  it('первая оплата по резерву pre_checkout — подписка по датам Telegram, B6 со ссылкой; повтор — без изменений', async () => {
    const user = await createTestUser(testDb.db);
    const payload = payloadOf(user.userId);
    const reservation = await reserve(user.userId, payload);
    const expiresAt = new Date('2026-10-29T12:00:07Z');
    const eventId = await successfulPayment({
      chatId: user.chatId,
      payload,
      charge: 'stxFirst1',
      expiresAt,
    });

    const outcome = await runStarsProcessEvent(ctx(), { event_id: eventId });
    expect(outcome).toMatchObject({
      status: 'payment',
      outcome: { status: 'applied', decision: 'create', paymentId: reservation },
    });
    const [subscription] = await subscriptionsOf(user.userId);
    expect(subscription).toMatchObject({
      provider: 'stars',
      status: 'active',
      auto_renew: true,
      current_period_start: NOW,
      current_period_end: expiresAt,
      next_charge_at: null,
      provider_ref: 'stxFirst1',
      invoice_payload: payload,
      price_amount: 299,
      price_currency: 'XTR',
    });
    const payment = await testDb.db
      .selectFrom('payments')
      .selectAll()
      .where('id', '=', reservation)
      .executeTakeFirstOrThrow();
    expect(payment).toMatchObject({
      status: 'succeeded',
      provider_payment_id: 'stxFirst1',
      subscription_id: subscription?.id,
      period_end: expiresAt,
    });
    expect(await accessStateOf(user.userId)).toBe('paid');
    // B6 со ссылкой в канал — через channel.invite (§7.2, 9290).
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.channelInvite,
        data: { user_id: user.userId, b6_payment_id: reservation },
      },
    ]);
    const processed = await testDb.db
      .selectFrom('webhook_events')
      .select('processed_at')
      .where('id', '=', eventId)
      .executeTakeFirstOrThrow();
    expect(processed.processed_at).toEqual(NOW);

    // Повтор задачи — событие уже обработано; тот же апдейт второй раз — платёж тот же.
    sent.length = 0;
    expect(await runStarsProcessEvent(ctx(), { event_id: eventId })).toEqual({
      status: 'skipped',
      reason: 'already_processed',
    });
    const again = await successfulPayment({
      chatId: user.chatId,
      payload,
      charge: 'stxFirst1',
      expiresAt,
    });
    expect(await runStarsProcessEvent(ctx(), { event_id: again })).toMatchObject({
      outcome: { status: 'unchanged', paymentId: reservation },
    });
    expect(sent).toEqual([]);
    expect(await subscriptionsOf(user.userId)).toHaveLength(1);
  });

  it('продление: следующий период по дате Telegram, номер периода растёт, без B6', async () => {
    const paid = await paidStars();
    now = plusDays(NOW, 30);
    const expiresAt = plusDays(NOW, 60);
    const outcome = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: paid.chatId,
        payload: paid.payload,
        charge: 'stxRenew1',
        expiresAt,
        first: false,
      }),
    });
    expect(outcome).toMatchObject({
      outcome: { status: 'applied', decision: 'extend', subscriptionId: paid.subscriptionId },
    });
    const [subscription] = await subscriptionsOf(paid.userId);
    expect(subscription).toMatchObject({
      auto_renew: true,
      period_no: 2,
      current_period_end: expiresAt,
      // Продление не меняет первую оплату подписки — по ней отменяется продление.
      provider_ref: paid.charge,
    });
    const renewal = await testDb.db
      .selectFrom('payments')
      .select(['kind', 'subscription_id', 'status'])
      .where('provider_payment_id', '=', 'stxRenew1')
      .executeTakeFirstOrThrow();
    expect(renewal).toEqual({
      kind: 'renewal',
      subscription_id: paid.subscriptionId,
      status: 'succeeded',
    });
    expect(sent).toEqual([]);
  });

  it('старый счёт оплачен заново после истечения — та же подписка оживает, продление — по новой оплате, B6', async () => {
    const paid = await paidStars();
    await testDb.db
      .updateTable('subscriptions')
      .set({ status: 'expired', auto_renew: false, expired_at: NOW })
      .where('id', '=', paid.subscriptionId)
      .execute();
    now = plusDays(NOW, 40);
    const expiresAt = plusDays(NOW, 70);
    const outcome = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: paid.chatId,
        payload: paid.payload,
        charge: 'stxAgain1',
        expiresAt,
      }),
    });
    expect(outcome).toMatchObject({ outcome: { status: 'applied', decision: 'extend' } });
    const subscriptions = await subscriptionsOf(paid.userId);
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]).toMatchObject({
      status: 'active',
      auto_renew: true,
      expired_at: null,
      current_period_start: now,
      current_period_end: expiresAt,
      provider_ref: 'stxAgain1',
    });
    const payment = await testDb.db
      .selectFrom('payments')
      .select(['id', 'kind'])
      .where('provider_payment_id', '=', 'stxAgain1')
      .executeTakeFirstOrThrow();
    expect(payment.kind).toBe('manual');
    expect(sent).toContainEqual({
      name: JOB_QUEUES.channelInvite,
      data: { user_id: paid.userId, b6_payment_id: payment.id },
    });
  });

  it('продление неизвестной подписки (первая оплата не дошла) — оформляем по нему', async () => {
    const user = await createTestUser(testDb.db);
    const payload = payloadOf(user.userId);
    const outcome = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: user.chatId,
        payload,
        charge: 'stxOrphan1',
        expiresAt: plusDays(NOW, 30),
        first: false,
      }),
    });
    expect(outcome).toMatchObject({ outcome: { status: 'applied', decision: 'create' } });
    expect(await subscriptionsOf(user.userId)).toMatchObject([
      { provider: 'stars', invoice_payload: payload, provider_ref: 'stxOrphan1' },
    ]);
  });

  it('счёт другого пользователя или неизвестный плательщик — отказ в лог, событие закрыто', async () => {
    const owner = await createTestUser(testDb.db);
    const payer = await createTestUser(testDb.db);
    const foreign = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: payer.chatId,
        payload: payloadOf(owner.userId),
        charge: 'stxForeign1',
        expiresAt: plusDays(NOW, 30),
      }),
    });
    expect(foreign).toEqual({
      status: 'payment',
      outcome: { status: 'rejected', reason: 'foreign_payload' },
    });
    const unknown = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: 999_999_999,
        payload: payloadOf(owner.userId),
        charge: 'stxUnknown1',
        expiresAt: plusDays(NOW, 30),
      }),
    });
    expect(unknown).toMatchObject({ outcome: { status: 'rejected', reason: 'unknown_user' } });
    expect(await subscriptionsOf(owner.userId)).toEqual([]);
    expect(await subscriptionsOf(payer.userId)).toEqual([]);
  });

  it('конфликт: подписка ЮKassa с автопродлением — +период без автопродления и отмена у Telegram (§8.1)', async () => {
    const user = await createTestUser(testDb.db);
    await insertYooKassaRenewing(user.userId);
    const payload = payloadOf(user.userId);
    await reserve(user.userId, payload);
    const outcome = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: user.chatId,
        payload,
        charge: 'stxConflict1',
        expiresAt: plusDays(NOW, 30),
      }),
    });
    expect(outcome).toMatchObject({ outcome: { status: 'applied', cancelAtProvider: true } });
    const stars = (await subscriptionsOf(user.userId)).find((s) => s.provider === 'stars');
    expect(stars).toMatchObject({ auto_renew: false });
    expect(sent).toContainEqual({
      name: JOB_QUEUES.starsCancel,
      data: { subscription_id: stars?.id },
    });
  });

  it('апдейт не по схеме — ошибка в лог, событие закрыто (повтор не поможет)', async () => {
    const eventId = await event('successful_payment', 'stxBroken', { from_id: 'x' });
    expect(await runStarsProcessEvent(ctx(), { event_id: eventId })).toEqual({
      status: 'failed',
      reason: 'invalid_payload',
    });
    expect(await runStarsProcessEvent(ctx(), { event_id: 'not-a-uuid' })).toEqual({
      status: 'failed',
      reason: 'invalid_job',
    });
  });
});

describe('stars.process_event: refunded_payment (§8.4 п. 5)', () => {
  const refunded = (paid: { chatId: number; payload: string; charge: string }) =>
    event('refunded_payment', paid.charge, {
      from_id: paid.chatId,
      currency: 'XTR',
      total_amount: 299,
      invoice_payload: paid.payload,
      telegram_payment_charge_id: paid.charge,
      date: unix(now),
    });

  it('наш возврат (billing.refund ещё не записал исход) — строка отмечена, период откатан, доступ закрыт', async () => {
    const paid = await paidStars();
    const refundId = await insertAdminRefund(paid.paymentId);
    const outcome = await runStarsProcessEvent(ctx(), { event_id: await refunded(paid) });
    expect(outcome).toEqual({
      status: 'refund',
      outcome: { status: 'applied', refundId },
    });
    const row = await testDb.db
      .selectFrom('refunds')
      .select(['status', 'provider_refund_id', 'reason'])
      .where('id', '=', refundId)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ status: 'succeeded', provider_refund_id: paid.charge, reason: 'admin' });
    const [subscription] = await subscriptionsOf(paid.userId);
    expect(subscription).toMatchObject({ status: 'expired', auto_renew: false });
    expect(await accessStateOf(paid.userId)).toBe('inactive');
    expect(sent.map((job) => [job.name, job.data.kind ?? null])).toEqual([
      [JOB_QUEUES.outboxDispatch, 'b4'],
      [JOB_QUEUES.channelKick, null],
    ]);
  });

  it('возврат мимо нас — строка external, откат и отмена продления у Telegram; повтор — без изменений', async () => {
    const paid = await paidStars();
    const eventId = await refunded(paid);
    expect(await runStarsProcessEvent(ctx(), { event_id: eventId })).toMatchObject({
      outcome: { status: 'applied' },
    });
    const rows = await testDb.db
      .selectFrom('refunds')
      .select(['reason', 'status', 'amount', 'provider_refund_id'])
      .where('payment_id', '=', paid.paymentId)
      .execute();
    expect(rows).toEqual([
      { reason: 'external', status: 'succeeded', amount: 299, provider_refund_id: paid.charge },
    ]);
    expect(sent.map((job) => job.name)).toEqual([
      JOB_QUEUES.starsCancel,
      JOB_QUEUES.outboxDispatch,
      JOB_QUEUES.channelKick,
    ]);
    expect(sent[0]?.data).toEqual({ subscription_id: paid.subscriptionId });

    sent.length = 0;
    expect(await runStarsProcessEvent(ctx(), { event_id: await refunded(paid) })).toMatchObject({
      outcome: { status: 'unchanged' },
    });
    expect(sent).toEqual([]);
  });

  it('возврат по неизвестному платежу — пропуск', async () => {
    const user = await createTestUser(testDb.db);
    expect(
      await runStarsProcessEvent(ctx(), {
        event_id: await refunded({
          chatId: user.chatId,
          payload: payloadOf(user.userId),
          charge: 'stxNobody',
        }),
      }),
    ).toEqual({ status: 'refund', outcome: { status: 'skipped', reason: 'unknown_payment' } });
  });
});

describe('stars.process_event: апдейт subscription (§8.4 п. 4)', () => {
  const update = (paid: { chatId: number; payload: string }, state: string) =>
    event(`subscription.${state}`, paid.payload, {
      from_id: paid.chatId,
      invoice_payload: paid.payload,
      state,
    });
  const autoRenewOf = async (id: string) =>
    (
      await testDb.db
        .selectFrom('subscriptions')
        .select('auto_renew')
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
    ).auto_renew;

  it('canceled — автопродление выключено, доступ до конца периода; active — снова включено', async () => {
    const paid = await paidStars();
    expect(await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'canceled') })).toEqual(
      {
        status: 'subscription',
        outcome: { status: 'updated', subscriptionId: paid.subscriptionId },
      },
    );
    expect(await autoRenewOf(paid.subscriptionId)).toBe(false);
    expect(await accessStateOf(paid.userId)).toBe('paid');
    expect(
      await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'canceled') }),
    ).toMatchObject({ outcome: { status: 'unchanged' } });

    expect(
      await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'active') }),
    ).toMatchObject({ outcome: { status: 'updated' } });
    expect(await autoRenewOf(paid.subscriptionId)).toBe(true);
    expect(sent).toEqual([]);
  });

  it('failed — автопродление выключено: доступ кончится с периодом, без запаса на продление', async () => {
    const paid = await paidStars();
    await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'failed') });
    expect(await autoRenewOf(paid.subscriptionId)).toBe(false);
    // Период прошёл — доступа нет сразу (у подписки с автопродлением был бы запас 24 ч).
    now = plusDays(NOW, 30.01);
    await recomputeUserAccess(ctx(), paid.userId);
    expect(await accessStateOf(paid.userId)).toBe('inactive');
  });

  it('active при другой подписке с автопродлением — снова отмена у Telegram и сообщение', async () => {
    const paid = await paidStars();
    await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'canceled') });
    await insertYooKassaRenewing(paid.userId);
    sent.length = 0;
    expect(
      await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'active') }),
    ).toMatchObject({ outcome: { status: 'conflict', subscriptionId: paid.subscriptionId } });
    expect(await autoRenewOf(paid.subscriptionId)).toBe(false);
    expect(sent).toEqual([
      { name: JOB_QUEUES.starsCancel, data: { subscription_id: paid.subscriptionId } },
      expect.objectContaining({
        name: JOB_QUEUES.outboxDispatch,
        data: expect.objectContaining({ kind: 'stars_conflict', user_id: paid.userId }),
      }),
    ]);
  });

  it('active у истёкшей подписки — ждём оплату; неизвестный счёт — пропуск, а если оплата в очереди — повтор', async () => {
    const paid = await paidStars();
    await testDb.db
      .updateTable('subscriptions')
      .set({ status: 'expired', auto_renew: false, expired_at: NOW })
      .where('id', '=', paid.subscriptionId)
      .execute();
    expect(
      await runStarsProcessEvent(ctx(), { event_id: await update(paid, 'active') }),
    ).toMatchObject({ outcome: { status: 'skipped', reason: 'expired' } });

    const user = await createTestUser(testDb.db);
    const payload = payloadOf(user.userId);
    expect(
      await runStarsProcessEvent(ctx(), {
        event_id: await update({ chatId: user.chatId, payload }, 'canceled'),
      }),
    ).toMatchObject({ outcome: { status: 'skipped', reason: 'unknown_subscription' } });

    // Оплата этого счёта ещё не обработана — апдейт подписки её обогнал: повтор задачи.
    await successfulPayment({
      chatId: user.chatId,
      payload,
      charge: 'stxInFlight',
      expiresAt: plusDays(NOW, 30),
    });
    const early = await update({ chatId: user.chatId, payload }, 'canceled');
    await expect(runStarsProcessEvent(ctx(), { event_id: early })).rejects.toBeInstanceOf(
      SubscriptionNotReadyError,
    );
    const pending = await testDb.db
      .selectFrom('webhook_events')
      .select('processed_at')
      .where('id', '=', early)
      .executeTakeFirstOrThrow();
    expect(pending.processed_at).toBeNull();
  });
});

describe('stars.cancel (§8.4 п. 5)', () => {
  it('editUserStarSubscription по первой оплате подписки и Telegram id', async () => {
    const paid = await paidStars();
    expect(await runStarsCancel(apiCtx(), { subscription_id: paid.subscriptionId })).toEqual({
      status: 'canceled',
      subscriptionId: paid.subscriptionId,
    });
    expect(telegram.calls).toEqual([
      {
        method: 'editUserStarSubscription',
        payload: {
          user_id: paid.chatId,
          telegram_payment_charge_id: paid.charge,
          is_canceled: true,
        },
      },
    ]);
  });

  it('отказ Telegram — в лог без повторов; сбой сети или 5xx — исключение (повтор pg-boss)', async () => {
    const paid = await paidStars();
    telegram.respond(() => ({
      error: { error_code: 400, description: 'Bad Request: SUBSCRIPTION_NOT_ACTIVE' },
    }));
    expect(await runStarsCancel(apiCtx(), { subscription_id: paid.subscriptionId })).toEqual({
      status: 'rejected',
      code: 'Bad Request: SUBSCRIPTION_NOT_ACTIVE',
    });
    telegram.respond(() => ({ error: { error_code: 502, description: 'Bad Gateway' } }));
    await expect(
      runStarsCancel(apiCtx(), { subscription_id: paid.subscriptionId }),
    ).rejects.toThrow();
  });

  it('не Stars или нет подписки — пропуск', async () => {
    expect(await runStarsCancel(apiCtx(), { subscription_id: randomUUID() })).toEqual({
      status: 'skipped',
      reason: 'not_found',
    });
    const user = await createTestUser(testDb.db);
    await insertYooKassaRenewing(user.userId);
    const [yookassa] = await subscriptionsOf(user.userId);
    expect(await runStarsCancel(apiCtx(), { subscription_id: yookassa?.id })).toEqual({
      status: 'skipped',
      reason: 'not_stars',
    });
    expect(telegram.calls).toEqual([]);
  });
});

describe('billing.refund для Stars (§8.4 п. 5)', () => {
  const refundCtx = () => ({ ...ctx(), providers: { stars: starsProvider(telegram.api) } });

  it('возврат, потом отмена продления у Telegram; прошёл — откат периода и доступ закрыт', async () => {
    const paid = await paidStars();
    const refundId = await insertAdminRefund(paid.paymentId);
    expect(await runRefund(refundCtx(), { refund_id: refundId })).toEqual({
      status: 'succeeded',
      refundId,
    });
    expect(telegram.calls.map((call) => call.method)).toEqual([
      'refundStarPayment',
      'editUserStarSubscription',
    ]);
    expect(telegram.calls[0]?.payload).toEqual({
      user_id: paid.chatId,
      telegram_payment_charge_id: paid.charge,
    });
    const refund = await testDb.db
      .selectFrom('refunds')
      .select(['status', 'provider_refund_id'])
      .where('id', '=', refundId)
      .executeTakeFirstOrThrow();
    expect(refund).toEqual({ status: 'succeeded', provider_refund_id: paid.charge });
    expect(await accessStateOf(paid.userId)).toBe('inactive');
    // `refunded_payment` после нашего возврата — без изменений.
    const late = await event('refunded_payment', paid.charge, {
      from_id: paid.chatId,
      currency: 'XTR',
      total_amount: 299,
      invoice_payload: paid.payload,
      telegram_payment_charge_id: paid.charge,
    });
    expect(await runStarsProcessEvent(ctx(), { event_id: late })).toMatchObject({
      outcome: { status: 'unchanged', refundId },
    });
  });

  it('уже возвращён (повтор после сбоя) — успех; подписка уже отменена — возврату не мешает', async () => {
    const paid = await paidStars();
    const refundId = await insertAdminRefund(paid.paymentId);
    telegram.respond((call) =>
      call.method === 'refundStarPayment'
        ? { error: { error_code: 400, description: 'Bad Request: CHARGE_ALREADY_REFUNDED' } }
        : { error: { error_code: 400, description: 'Bad Request: SUBSCRIPTION_NOT_ACTIVE' } },
    );
    expect(await runRefund(refundCtx(), { refund_id: refundId })).toMatchObject({
      status: 'succeeded',
    });
  });

  it('Telegram отказал в возврате — строка canceled, разбирает человек', async () => {
    const paid = await paidStars();
    const refundId = await insertAdminRefund(paid.paymentId);
    telegram.respond((call) =>
      call.method === 'refundStarPayment'
        ? { error: { error_code: 400, description: 'Bad Request: CHARGE_NOT_FOUND' } }
        : defaultResult(call),
    );
    expect(await runRefund(refundCtx(), { refund_id: refundId })).toEqual({
      status: 'rejected',
      code: 'Bad Request: CHARGE_NOT_FOUND',
    });
    const refund = await testDb.db
      .selectFrom('refunds')
      .select('status')
      .where('id', '=', refundId)
      .executeTakeFirstOrThrow();
    expect(refund.status).toBe('canceled');
    expect(await accessStateOf(paid.userId)).toBe('paid');
    // Возврата нет — продление у Telegram не трогаем.
    expect(telegram.calls.map((call) => call.method)).toEqual(['refundStarPayment']);
  });
});

describe('stars.reconcile (§8.4 п. 5)', () => {
  it('от сохранённого смещения: пропущенные оплата и возврат применены, старые резервы отменены', async () => {
    const paid = await paidStars();
    const refundedPaid = await paidStars();
    const missed = await createTestUser(testDb.db);
    const missedPayload = payloadOf(missed.userId);
    const staleReservation = await reserve(
      missed.userId,
      payloadOf(missed.userId),
      new Date(NOW.getTime() - 2 * 3600_000),
    );
    const freshReservation = await reserve(missed.userId, payloadOf(missed.userId));
    await testDb.db.updateTable('app_settings').set({ stars_transactions_offset: 5 }).execute();
    const user = (id: number) => ({ id, is_bot: false, first_name: 'Тест' });
    const transactions = [
      // Уже применённая апдейтом оплата.
      {
        id: paid.charge,
        amount: 299,
        date: unix(NOW),
        source: {
          type: 'user',
          transaction_type: 'invoice_payment',
          user: user(paid.chatId),
          invoice_payload: paid.payload,
          subscription_period: 2_592_000,
        },
      },
      // Оплата, апдейт которой потерялся.
      {
        id: 'stxMissed1',
        amount: 299,
        date: unix(NOW),
        source: {
          type: 'user',
          transaction_type: 'invoice_payment',
          user: user(missed.chatId),
          invoice_payload: missedPayload,
          subscription_period: 2_592_000,
        },
      },
      // Возврат, апдейт которого потерялся.
      {
        id: refundedPaid.charge,
        amount: 299,
        date: unix(NOW),
        receiver: {
          type: 'user',
          transaction_type: 'invoice_payment',
          user: user(refundedPaid.chatId),
          invoice_payload: refundedPaid.payload,
        },
      },
      // Вывод на Fragment — не платёж подписки.
      { id: 'fragment-1', amount: 1000, date: unix(NOW), receiver: { type: 'fragment' } },
    ];
    telegram.respond((call) =>
      call.method === 'getStarTransactions' ? { transactions } : defaultResult(call),
    );

    expect(await reconcileStars(apiCtx())).toEqual({
      checked: 4,
      applied: 2,
      expired: 1,
      offset: 9,
    });
    expect(telegram.calls).toEqual([
      { method: 'getStarTransactions', payload: { offset: 5, limit: 100 } },
    ]);
    expect(await subscriptionsOf(missed.userId)).toMatchObject([
      {
        provider: 'stars',
        invoice_payload: missedPayload,
        provider_ref: 'stxMissed1',
        // Точной даты транзакция не сообщает: оплата + период подписки.
        current_period_end: plusDays(NOW, 30),
      },
    ]);
    expect(await accessStateOf(refundedPaid.userId)).toBe('inactive');
    const reservations = await testDb.db
      .selectFrom('payments')
      .select(['id', 'status', 'processed_at'])
      .where('id', 'in', [staleReservation, freshReservation])
      .orderBy('created_at')
      .execute();
    expect(reservations).toEqual([
      { id: staleReservation, status: 'canceled', processed_at: null },
      { id: freshReservation, status: 'pre_checkout', processed_at: null },
    ]);
    const settings = await testDb.db
      .selectFrom('app_settings')
      .select('stars_transactions_offset')
      .executeTakeFirstOrThrow();
    expect(settings.stars_transactions_offset).toBe(9);

    // Следующая сверка — с нового смещения; пустая страница смещение не двигает.
    telegram.calls.length = 0;
    telegram.respond((call) =>
      call.method === 'getStarTransactions' ? { transactions: [] } : defaultResult(call),
    );
    expect(await reconcileStars(apiCtx())).toMatchObject({ checked: 0, offset: 9 });
    expect(telegram.calls).toEqual([
      { method: 'getStarTransactions', payload: { offset: 9, limit: 100 } },
    ]);
  });

  it('оплата по отменённому сверкой резерву всё же пришла — строка резерва, оплата применена', async () => {
    const user = await createTestUser(testDb.db);
    const payload = payloadOf(user.userId);
    const reservation = await reserve(user.userId, payload, new Date(NOW.getTime() - 2 * 3600_000));
    telegram.respond((call) =>
      call.method === 'getStarTransactions' ? { transactions: [] } : defaultResult(call),
    );
    await testDb.db.updateTable('app_settings').set({ stars_transactions_offset: 0 }).execute();
    await reconcileStars(apiCtx());
    const outcome = await runStarsProcessEvent(ctx(), {
      event_id: await successfulPayment({
        chatId: user.chatId,
        payload,
        charge: 'stxLate1',
        expiresAt: plusDays(NOW, 30),
      }),
    });
    expect(outcome).toMatchObject({ outcome: { status: 'applied', paymentId: reservation } });
  });
});
