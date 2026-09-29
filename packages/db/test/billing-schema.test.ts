import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadAccessSources, loadSubscriptionSources } from '../src/access.ts';
import {
  PAYMENT_KINDS,
  PAYMENT_METHOD_STATUSES,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  REFUND_REASONS,
  REFUND_STATUSES,
  SUBSCRIPTION_STATUSES,
} from '../src/enums.ts';
import type { Database, Payments, Subscriptions } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Схема подписок и платежей (PLAN §8, §9; этап 5.1, миграция 20260929150000_billing).

const UNIQUE_VIOLATION = { code: '23505' };
// ON DELETE RESTRICT — restrict_violation, а не foreign_key_violation.
const RESTRICT_VIOLATION = { code: '23001' };
const CHECK_VIOLATION = { code: '23514' };

const START = new Date('2026-09-29T10:00:00Z');
const END = new Date('2026-10-29T10:00:00Z');

let testDb: TestDatabase;
let db: Database;
let planId: string;

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const plan = await db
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
  await sql`TRUNCATE users CASCADE`.execute(db);
});

async function insertUser(): Promise<string> {
  const row = await db
    .insertInto('users')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertMethod(userId: string, values: Record<string, unknown> = {}) {
  const row = await db
    .insertInto('payment_methods')
    .values({
      user_id: userId,
      provider_pm_id: `pm-${Math.random()}`,
      type: 'bank_card',
      ...values,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

// Тесты намеренно передают недопустимые значения, поэтому вход не типизирован.
async function insertSubscription(userId: string, values: Record<string, unknown> = {}) {
  const row = await db
    .insertInto('subscriptions')
    .values({
      user_id: userId,
      plan_id: planId,
      provider: 'stars',
      auto_renew: false,
      current_period_start: START,
      current_period_end: END,
      price_amount: 299,
      price_currency: 'XTR',
      period_days: 30,
      ...values,
    } as Insertable<Subscriptions>)
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertPayment(userId: string, values: Record<string, unknown> = {}) {
  const row = await db
    .insertInto('payments')
    .values({
      user_id: userId,
      provider: 'yookassa',
      kind: 'initial',
      amount: 49900,
      currency: 'RUB',
      idempotence_key: `key-${Math.random()}`,
      ...values,
    } as Insertable<Payments>)
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

describe('CHECK-и принимают ровно значения src/enums.ts', () => {
  it('subscriptions.provider и subscriptions.status', async () => {
    const userId = await insertUser();
    const method = await insertMethod(userId);
    for (const provider of PAYMENT_PROVIDERS) {
      await insertSubscription(
        userId,
        provider === 'yookassa'
          ? { provider, price_amount: 49900, price_currency: 'RUB', payment_method_id: method }
          : { provider },
      );
    }
    for (const status of SUBSCRIPTION_STATUSES) {
      await insertSubscription(userId, {
        status,
        ...(status === 'expired' ? { expired_at: END } : {}),
      });
    }
    await expect(insertSubscription(userId, { provider: 'card' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertSubscription(userId, { status: 'canceled' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });

  it('payments.provider, kind и status', async () => {
    const userId = await insertUser();
    for (const provider of PAYMENT_PROVIDERS) {
      await insertPayment(
        userId,
        provider === 'stars'
          ? { provider, amount: 299, currency: 'XTR', idempotence_key: null }
          : {},
      );
    }
    for (const kind of PAYMENT_KINDS) await insertPayment(userId, { kind });
    for (const status of PAYMENT_STATUSES) {
      const paid = ['succeeded', 'duplicate', 'refunded'].includes(status);
      await insertPayment(
        userId,
        status === 'pre_checkout'
          ? { provider: 'stars', amount: 299, currency: 'XTR', status, stars_payload: 'sub:x:1' }
          : { status, paid_at: paid ? START : null },
      );
    }
    await expect(insertPayment(userId, { kind: 'gift' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertPayment(userId, { status: 'failed' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });

  it('payment_methods.status, refunds.status и refunds.reason', async () => {
    const userId = await insertUser();
    for (const status of PAYMENT_METHOD_STATUSES) {
      await insertMethod(userId, {
        status,
        revoked_at: status === 'revoked_by_user' ? START : null,
      });
    }
    await expect(insertMethod(userId, { status: 'deleted' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );

    const payment = await insertPayment(userId, { status: 'succeeded', paid_at: START });
    const admin = await db
      .insertInto('admin_users')
      .values({
        email: 'refund@example.com',
        password_hash: '$argon2id$v=19$x',
        totp_secret: 'X',
        role: 'admin',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const status of REFUND_STATUSES) {
      for (const reason of REFUND_REASONS) {
        await db
          .insertInto('refunds')
          .values({
            payment_id: payment,
            amount: 100,
            status,
            reason,
            admin_id: reason === 'admin' ? admin.id : null,
          })
          .execute();
      }
    }
    const refund = (values: Record<string, unknown>) =>
      db
        .insertInto('refunds')
        .values({ payment_id: payment, amount: 100, reason: 'duplicate', ...values } as never)
        .execute();
    await expect(refund({ status: 'failed' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(refund({ reason: 'fraud' })).rejects.toMatchObject(CHECK_VIOLATION);
    // Возврат из админки — с автором, остальные — без.
    await expect(refund({ reason: 'admin' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(refund({ admin_id: admin.id })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(refund({ amount: 0 })).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('subscriptions', () => {
  it('одна подписка с автопродлением на пользователя (§8.1); истёкшие и без автопродления не мешают', async () => {
    const userId = await insertUser();
    await insertSubscription(userId, { auto_renew: true });
    await expect(insertSubscription(userId, { auto_renew: true })).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    await expect(
      insertSubscription(userId, { auto_renew: true, status: 'past_due' }),
    ).rejects.toMatchObject(UNIQUE_VIOLATION);
    await insertSubscription(userId, { auto_renew: false });
    await insertSubscription(userId, { status: 'expired', expired_at: END });
    // У другого пользователя — своя.
    await insertSubscription(await insertUser(), { auto_renew: true });
  });

  it('валюта — по провайдеру; поля провайдера — только у своего', async () => {
    const userId = await insertUser();
    const method = await insertMethod(userId);
    await expect(insertSubscription(userId, { price_currency: 'RUB' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertSubscription(userId, { payment_method_id: method })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertSubscription(userId, { next_charge_at: END })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertSubscription(userId, {
        provider: 'yookassa',
        price_amount: 49900,
        price_currency: 'RUB',
        invoice_payload: 'sub:x:1',
      }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await insertSubscription(userId, { invoice_payload: 'sub:x:1', provider_ref: 'charge-1' });
    await expect(insertSubscription(userId, { invoice_payload: 'sub:x:1' })).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
  });

  it('автопродление ЮKassa — только с сохранённым способом; без автопродления списаний нет', async () => {
    const userId = await insertUser();
    const yookassa = { provider: 'yookassa', price_amount: 49900, price_currency: 'RUB' };
    await expect(
      insertSubscription(userId, { ...yookassa, auto_renew: true }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      insertSubscription(userId, {
        ...yookassa,
        payment_method_id: await insertMethod(userId),
        next_charge_at: END,
      }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await insertSubscription(userId, {
      ...yookassa,
      auto_renew: true,
      payment_method_id: await insertMethod(userId),
      next_charge_at: END,
    });
  });

  it('истёкшая — с временем и без автопродления; grace — только у past_due; период вперёд', async () => {
    const userId = await insertUser();
    await expect(insertSubscription(userId, { status: 'expired' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertSubscription(userId, { expired_at: END })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertSubscription(userId, { status: 'expired', expired_at: END, auto_renew: true }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertSubscription(userId, { grace_until: END })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await insertSubscription(userId, { status: 'past_due', grace_until: END });
    await expect(insertSubscription(userId, { current_period_end: START })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });
});

describe('payments', () => {
  it('provider_payment_id уникален у провайдера; ключ идемпотентности — у ЮKassa обязателен и уникален', async () => {
    const userId = await insertUser();
    await insertPayment(userId, { provider_payment_id: 'p-1', idempotence_key: 'k-1' });
    await expect(insertPayment(userId, { provider_payment_id: 'p-1' })).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    await expect(insertPayment(userId, { idempotence_key: 'k-1' })).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    await expect(insertPayment(userId, { idempotence_key: null })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    // У Stars тот же id — другой платёж.
    await insertPayment(userId, {
      provider: 'stars',
      amount: 299,
      currency: 'XTR',
      idempotence_key: null,
      provider_payment_id: 'p-1',
    });
  });

  it('время оплаты — ровно у succeeded, duplicate и refunded; валюта — по провайдеру', async () => {
    const userId = await insertUser();
    await expect(insertPayment(userId, { status: 'succeeded' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertPayment(userId, { status: 'pending', paid_at: START }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertPayment(userId, { currency: 'XTR' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertPayment(userId, { amount: 0 })).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('ссылки — только у ЮKassa, payload и резерв счёта — только у Stars', async () => {
    const userId = await insertUser();
    const stars = { provider: 'stars', amount: 299, currency: 'XTR', idempotence_key: null };
    await expect(
      insertPayment(userId, { ...stars, confirmation_url: 'https://yoomoney.ru/x' }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertPayment(userId, { ...stars, link_token: 't' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertPayment(userId, { stars_payload: 'sub:x:1' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertPayment(userId, { status: 'pre_checkout' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertPayment(userId, { confirmation_url: 'http://yoomoney.ru/x' }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await insertPayment(userId, {
      confirmation_url: 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=1',
      link_token: 'token-1',
    });
    await expect(insertPayment(userId, { link_token: 'token-1' })).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
  });

  it('оплаченный период — обе границы, конец позже начала; цепочка «Обновить ссылку» — не на себя', async () => {
    const userId = await insertUser();
    await expect(insertPayment(userId, { period_start: START })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(
      insertPayment(userId, { period_start: END, period_end: START }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    const first = await insertPayment(userId);
    const second = await insertPayment(userId);
    await db
      .updateTable('payments')
      .set({ superseded_by: second })
      .where('id', '=', first)
      .execute();
    await expect(
      db.updateTable('payments').set({ superseded_by: second }).where('id', '=', second).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('пользователя с платежами удалить нельзя (§9: платежи храним 5 лет)', async () => {
    const userId = await insertUser();
    await insertPayment(userId);
    await expect(db.deleteFrom('users').where('id', '=', userId).execute()).rejects.toMatchObject(
      RESTRICT_VIOLATION,
    );
  });
});

describe('payment_methods', () => {
  it('отказ от автосписаний — со временем; маска карты — цифры', async () => {
    const userId = await insertUser();
    await expect(insertMethod(userId, { status: 'revoked_by_user' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertMethod(userId, { revoked_at: START })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertMethod(userId, { card_last4: '12a4' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertMethod(userId, { expiry_month: 13 })).rejects.toMatchObject(CHECK_VIOLATION);
    await insertMethod(userId, {
      card_first6: '555555',
      card_last4: '4477',
      card_type: 'MasterCard',
      expiry_month: 12,
      expiry_year: 2030,
    });
    await expect(insertMethod(userId, { provider_pm_id: 'dup', type: ' ' })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });
});

describe('loadAccessSources', () => {
  it('триал и живые подписки; истёкшие не источник доступа', async () => {
    const userId = await insertUser();
    await db
      .updateTable('users')
      .set({ trial_started_at: START, trial_ends_at: END, access_state: 'trial' })
      .where('id', '=', userId)
      .execute();
    const later = new Date('2026-11-28T10:00:00Z');
    const live = await insertSubscription(userId, {
      status: 'past_due',
      grace_until: later,
      current_period_end: later,
    });
    const renewing = await insertSubscription(userId, { auto_renew: true });
    await insertSubscription(userId, { status: 'expired', expired_at: END });

    const sources = await loadAccessSources(db, userId);
    expect(sources).toMatchObject({
      accessState: 'trial',
      trialStartedAt: START,
      trialEndsAt: END,
    });
    // По концу периода.
    expect(sources?.subscriptions.map((s) => s.id)).toEqual([renewing, live]);
    expect(sources?.subscriptions[0]).toEqual({
      id: renewing,
      provider: 'stars',
      status: 'active',
      autoRenew: true,
      currentPeriodStart: START,
      currentPeriodEnd: END,
      graceUntil: null,
      nextChargeAt: null,
      priceAmount: 299,
      priceCurrency: 'XTR',
      periodDays: 30,
    });
    expect(await loadAccessSources(db, '00000000-0000-7000-8000-000000000000')).toBeUndefined();
  });

  it('блокировка строки users — только в транзакции и держится до её конца', async () => {
    const userId = await insertUser();
    await expect(loadAccessSources(db, userId, { lock: true })).rejects.toThrow(
      'только внутри транзакции',
    );
    let releaseFirst!: () => void;
    const firstHolds = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const order: string[] = [];
    const first = db.transaction().execute(async (trx) => {
      await loadAccessSources(trx, userId, { lock: true });
      locked();
      await firstHolds;
      order.push('first');
    });
    await lockTaken;
    const second = db.transaction().execute(async (trx) => {
      await loadAccessSources(trx, userId, { lock: true });
      order.push('second');
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual([]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });

  it('loadSubscriptionSources: подписки нескольких пользователей', async () => {
    const a = await insertUser();
    const b = await insertUser();
    const c = await insertUser();
    const subA = await insertSubscription(a);
    const subB = await insertSubscription(b, { auto_renew: true });
    await insertSubscription(c, { status: 'expired', expired_at: END });
    const map = await loadSubscriptionSources(db, [a, b, c]);
    expect(map.get(a)?.map((s) => s.id)).toEqual([subA]);
    expect(map.get(b)?.map((s) => s.id)).toEqual([subB]);
    expect(map.has(c)).toBe(false);
    expect((await loadSubscriptionSources(db, [])).size).toBe(0);
  });
});
