import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import {
  createYooKassaClient,
  DEFAULT_RECEIPT_SETTINGS,
  type YooKassaClient,
  yookassaProvider,
} from '@tema/yookassa';
import { createFakeYooKassa, type FakeYooKassa } from '@tema/yookassa/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  RECONCILE_PENDING_WINDOW_MS,
  reconcileDaily,
  reconcilePending,
  runCreateLink,
  runProcessEvent,
  type YooKassaWorkerContext,
} from '../src/billing/yookassa.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// Задачи ЮKassa (PLAN §8.3, §10, §18 п. 5; этап 5.2) на настоящем PostgreSQL и подменном
// сервере ЮKassa: ссылка в боте (B5), «Обновить ссылку», уведомление, сверки.

let testDb: TestDatabase;
let fake: FakeYooKassa;
let client: YooKassaClient;
let now = new Date();
const RETURN_URL = 'https://t.me/tema_test_bot';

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
    returnUrl: RETURN_URL,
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

async function paymentRow(userId: string, values: Record<string, unknown> = {}) {
  const row = await testDb.db
    .insertInto('payments')
    .values({
      user_id: userId,
      provider: 'yookassa',
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'creating',
      idempotence_key: `bot-${randomUUID()}`,
      ...values,
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function payment(id: string) {
  return testDb.db
    .selectFrom('payments')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

/** Платёж в ЮKassa с нашей строкой в metadata — как его создал бы API или worker. */
async function remoteFor(rowId: string, key = `key-${rowId}`) {
  return client.createPayment(
    {
      amount: { value: '499.00', currency: 'RUB' },
      capture: true,
      metadata: { payment_row_id: rowId, kind: 'initial', period_no: '1' },
      save_payment_method: true,
      confirmation: { type: 'redirect', return_url: RETURN_URL },
    },
    key,
  );
}

describe('yookassa.create_link — ссылка в боте (B5)', () => {
  it('платёж с ключом строки, строка pending со ссылкой, B5 ответом на кнопку', async () => {
    const user = await createTestUser(testDb.db);
    await testDb.db
      .updateTable('users')
      .set({ email: 'b@example.com' })
      .where('id', '=', user.userId)
      .execute();
    const id = await paymentRow(user.userId);
    const before = fake.requests.length;
    expect(await runCreateLink(ctx(), { payment_id: id })).toEqual({
      status: 'sent',
      paymentId: id,
    });
    const row = await payment(id);
    expect(row).toMatchObject({ status: 'pending' });
    const created = fake.payments.get(row.provider_payment_id ?? '');
    expect(row.confirmation_url).toBe(created?.confirmation?.confirmation_url);
    expect(fake.requests[before]).toMatchObject({
      method: 'POST',
      idempotenceKey: row.idempotence_key,
      body: {
        metadata: { payment_row_id: id, kind: 'initial', period_no: '1' },
        receipt: { customer: { email: 'b@example.com' } },
        confirmation: { return_url: RETURN_URL },
      },
    });
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'b5',
          priority: 'reply',
          pay_url: row.confirmation_url,
          payment_id: id,
        },
      },
    ]);
  });

  it('«Обновить ссылку»: прежняя не оплачена — новый платёж, B5 правкой того же сообщения', async () => {
    const user = await createTestUser(testDb.db);
    const old = await paymentRow(user.userId);
    const oldRemote = await remoteFor(old);
    await testDb.db
      .updateTable('payments')
      .set({ status: 'pending', provider_payment_id: oldRemote.id })
      .where('id', '=', old)
      .execute();
    const fresh = await paymentRow(user.userId);
    expect(
      await runCreateLink(ctx(), { payment_id: fresh, supersedes: old, edit_message_id: '731' }),
    ).toEqual({ status: 'sent', paymentId: fresh });
    const row = await payment(fresh);
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'b5',
          priority: 'reply',
          pay_url: row.confirmation_url,
          payment_id: fresh,
          edit_message_id: '731',
        },
      },
    ]);
  });

  it('«Обновить ссылку», а прежняя уже оплачена — оплата применяется (B6), новой ссылки нет', async () => {
    const user = await createTestUser(testDb.db);
    const old = await paymentRow(user.userId);
    const oldRemote = await remoteFor(old);
    await testDb.db
      .updateTable('payments')
      .set({ status: 'pending', provider_payment_id: oldRemote.id })
      .where('id', '=', old)
      .execute();
    fake.succeed(oldRemote.id);
    const fresh = await paymentRow(user.userId);
    await testDb.db
      .updateTable('payments')
      .set({ superseded_by: fresh })
      .where('id', '=', old)
      .execute();

    expect(await runCreateLink(ctx(), { payment_id: fresh, supersedes: old })).toEqual({
      status: 'previous_paid',
      paymentId: fresh,
    });
    expect((await payment(old)).status).toBe('succeeded');
    expect(await payment(fresh)).toMatchObject({
      status: 'canceled',
      cancellation_reason: 'previous_link_paid',
    });
    // B6 — через канал; B5 не отправлен.
    expect(sent.map((job) => job.name)).toEqual([JOB_QUEUES.channelInvite]);
  });

  it('ЮKassa отказала окончательно — строка отменена, пользователю — поддержка; временный сбой — повтор задачи', async () => {
    const user = await createTestUser(testDb.db);
    const id = await paymentRow(user.userId);
    fake.failNext({ status: 400, code: 'invalid_request' });
    expect(await runCreateLink(ctx(), { payment_id: id })).toEqual({
      status: 'rejected',
      code: 'invalid_request',
    });
    expect(await payment(id)).toMatchObject({
      status: 'canceled',
      cancellation_reason: 'create_failed: invalid_request',
    });
    expect(sent.map((job) => job.data.kind)).toEqual(['support']);

    const other = await paymentRow(user.userId);
    fake.failNext({ status: 500 });
    await expect(runCreateLink(ctx(), { payment_id: other })).rejects.toMatchObject({
      retriable: true,
    });
    expect((await payment(other)).status).toBe('creating');
  });
});

describe('yookassa.process_event — уведомление', () => {
  async function event(objectId: string, name = 'payment.succeeded') {
    const row = await testDb.db
      .insertInto('webhook_events')
      .values({
        provider: 'yookassa',
        event: name,
        object_id: objectId,
        payload: JSON.stringify({ type: 'notification', event: name, object: { id: objectId } }),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  it('GET платежа и applyPayment; отмечено; повтор — без изменений', async () => {
    const user = await createTestUser(testDb.db);
    const id = await paymentRow(user.userId);
    const remote = await remoteFor(id);
    fake.succeed(remote.id);
    // Вебхук раньше ответа API: у строки ещё нет id ЮKassa (§18 п. 5).
    const eventId = await event(remote.id);
    const outcome = await runProcessEvent(ctx(), { event_id: eventId });
    expect(outcome).toMatchObject({
      status: 'applied',
      outcome: { status: 'applied', paymentId: id },
    });
    expect(await payment(id)).toMatchObject({
      status: 'succeeded',
      provider_payment_id: remote.id,
    });
    const stored = await testDb.db
      .selectFrom('webhook_events')
      .select('processed_at')
      .where('id', '=', eventId)
      .executeTakeFirstOrThrow();
    expect(stored.processed_at).toEqual(now);
    expect(await runProcessEvent(ctx(), { event_id: eventId })).toEqual({
      status: 'skipped',
      reason: 'already_processed',
    });
  });

  it('платежа в ЮKassa нет — отмечено без изменений; прочие события — отмечены', async () => {
    expect(await runProcessEvent(ctx(), { event_id: await event('missing-payment') })).toEqual({
      status: 'skipped',
      reason: 'unknown_payment',
    });
    expect(
      await runProcessEvent(ctx(), { event_id: await event('pm-1', 'payment_method.active') }),
    ).toEqual({ status: 'ignored', event: 'payment_method.active' });
    expect(await runProcessEvent(ctx(), { event_id: randomUUID() })).toEqual({
      status: 'skipped',
      reason: 'not_found',
    });
  });
});

describe('сверка (§8.3 п. 7)', () => {
  it('ожидающий оплачен без уведомления — применён; строка без id ЮKassa — найдена по metadata', async () => {
    const user = await createTestUser(testDb.db);
    const withId = await paymentRow(user.userId);
    const remote = await remoteFor(withId);
    await testDb.db
      .updateTable('payments')
      .set({ status: 'pending', provider_payment_id: remote.id })
      .where('id', '=', withId)
      .execute();
    fake.succeed(remote.id);

    // Процесс упал между запросом в ЮKassa и записью ответа: строка `creating`, id неизвестен.
    const other = await createTestUser(testDb.db);
    const lost = await paymentRow(other.userId);
    const lostRemote = await remoteFor(lost);

    const result = await reconcilePending(ctx());
    expect(result.applied).toBeGreaterThanOrEqual(2);
    expect((await payment(withId)).status).toBe('succeeded');
    expect(await payment(lost)).toMatchObject({
      status: 'pending',
      provider_payment_id: lostRemote.id,
    });
  });

  it('строка без платежа в ЮKassa старше 70 минут — платёж не создан: canceled', async () => {
    const user = await createTestUser(testDb.db);
    const orphan = await paymentRow(user.userId, {
      created_at: new Date(Date.now() - RECONCILE_PENDING_WINDOW_MS - 60_000),
    });
    const result = await reconcilePending(ctx());
    expect(result.canceled).toBeGreaterThanOrEqual(1);
    expect(await payment(orphan)).toMatchObject({
      status: 'canceled',
      cancellation_reason: 'not_created',
    });
  });

  it('суточная: оплаченный платёж, уведомление о котором потерялось, — применён; повтор — без изменений', async () => {
    const user = await createTestUser(testDb.db);
    const id = await paymentRow(user.userId);
    const remote = await remoteFor(id);
    await testDb.db
      .updateTable('payments')
      .set({ status: 'pending', provider_payment_id: remote.id })
      .where('id', '=', id)
      .execute();
    fake.succeed(remote.id);
    const first = await reconcileDaily(ctx());
    expect(first.applied).toBeGreaterThanOrEqual(1);
    expect((await payment(id)).status).toBe('succeeded');
    const again = await reconcileDaily(ctx());
    expect(again.checked).toBe(first.checked);
    expect((await payment(id)).status).toBe('succeeded');
  });
});
