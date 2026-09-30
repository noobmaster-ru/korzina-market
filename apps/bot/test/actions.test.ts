import { randomBytes } from 'node:crypto';
import { JOB_QUEUES, loadCurrentDocuments } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { starsPayload } from '@tema/telegram/bot-api';
import { Redis } from 'iovalkey';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type BotActions,
  createBotActions,
  PRE_CHECKOUT_ERRORS,
  PRE_CHECKOUT_TTL_MS,
  UPDATE_SEEN_TTL_S,
} from '../src/actions.ts';
import type { BotUserProfile } from '../src/users.ts';
import { createFakeBoss, type FakeBoss } from './db-helpers.ts';
import { memoryLogger } from './helpers.ts';

// Сценарии бота (PLAN §7.1, §7.2; этап 4.4) на настоящем PostgreSQL и Valkey (TEST_VALKEY_URL,
// ключи с префиксом прогона). pg-boss подменён: задачи outbox — в таблице теста, в транзакции.

const TEST_VALKEY_URL = process.env.TEST_VALKEY_URL || 'redis://localhost:6379/1';
const NOW = new Date('2026-09-29T10:00:00Z');
const VALKEY_PREFIX = `tema-test:bot:${randomBytes(6).toString('hex')}:`;

let testDb: TestDatabase;
let fake: FakeBoss;
let valkey: Redis;
let actions: BotActions;
let now = NOW;
let nextId = 800_000;

const profile = (externalId: number): BotUserProfile => ({
  platform: 'telegram',
  externalId,
  username: 'buyer',
  firstName: 'Покупатель',
  lastName: null,
  languageCode: 'ru',
});

async function userIdOf(externalId: number): Promise<string> {
  const row = await testDb.db
    .selectFrom('user_identities')
    .select('user_id')
    .where('platform', '=', 'telegram')
    .where('external_id', '=', externalId)
    .executeTakeFirstOrThrow();
  return row.user_id;
}

/** Задачи outbox пользователя: вид, приоритет и учёт — по порядку постановки. */
async function outboxOf(userId: string) {
  return (await fake.jobs(JOB_QUEUES.outboxDispatch))
    .filter((job) => job.data.user_id === userId)
    .map((job) => ({
      kind: job.data.kind,
      priority: job.data.priority,
      notification: job.data.notification,
    }));
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  fake = await createFakeBoss(testDb);
  valkey = new Redis(TEST_VALKEY_URL, {
    connectionName: 'tema-bot-test',
    keyPrefix: VALKEY_PREFIX,
  });
  actions = createBotActions({
    db: testDb.db,
    boss: fake.boss,
    valkey,
    logger: memoryLogger().logger,
    now: () => now,
  });
});

afterAll(async () => {
  if (valkey !== undefined) {
    // SCAN не добавляет keyPrefix к шаблону — ключи прогона ищем по полному имени.
    const raw = new Redis(TEST_VALKEY_URL, { connectionName: 'tema-bot-test-cleanup' });
    try {
      const keys = await raw.keys(`${VALKEY_PREFIX}*`);
      if (keys.length > 0) await raw.del(...keys);
    } finally {
      raw.disconnect();
      valkey.disconnect();
    }
  }
  await testDb?.destroy();
});

describe('start', () => {
  it('первый /start: триал и B1 с учётом, без B2; повторный — B2 (§7.2, §18 п. 9)', async () => {
    nextId += 1;
    now = NOW;
    await actions.start(profile(nextId));
    const userId = await userIdOf(nextId);
    expect(
      await testDb.db
        .selectFrom('users')
        .select(['trial_started_at', 'access_state'])
        .where('id', '=', userId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ trial_started_at: NOW, access_state: 'trial' });
    expect(await outboxOf(userId)).toEqual([
      { kind: 'b1', priority: 'reply', notification: { kind: 'b1', ref: 'trial' } },
    ]);

    now = new Date(NOW.getTime() + 60_000);
    await actions.start(profile(nextId));
    expect(await outboxOf(userId)).toEqual([
      { kind: 'b1', priority: 'reply', notification: { kind: 'b1', ref: 'trial' } },
      { kind: 'b2', priority: 'reply', notification: undefined },
    ]);
    // Триал не начался заново.
    const user = await testDb.db
      .selectFrom('users')
      .select('trial_started_at')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    expect(user.trial_started_at).toEqual(NOW);
  });

  it('триал кончился — /start отвечает B4 без учёта: учёт у B4 по окончании доступа (§8.1)', async () => {
    nextId += 1;
    now = NOW;
    await actions.start(profile(nextId));
    const userId = await userIdOf(nextId);
    now = new Date('2026-11-01T10:00:00Z');
    await actions.start(profile(nextId));
    expect((await outboxOf(userId)).at(-1)).toEqual({
      kind: 'b4',
      priority: 'reply',
      notification: undefined,
    });
  });

  it('триал выключен в админке (trial_days = 0) — первый /start отвечает B4', async () => {
    nextId += 1;
    now = NOW;
    await testDb.db
      .updateTable('plans')
      .set({ trial_days: 0 })
      .where('is_active', '=', true)
      .execute();
    try {
      await actions.start(profile(nextId));
    } finally {
      await testDb.db
        .updateTable('plans')
        .set({ trial_days: 30 })
        .where('is_active', '=', true)
        .execute();
    }
    const userId = await userIdOf(nextId);
    expect(await outboxOf(userId)).toEqual([
      { kind: 'b4', priority: 'reply', notification: undefined },
    ]);
  });
});

describe('start: подписка (этап 5.1)', () => {
  it('триал кончился, а подписка оплачена — /start отвечает B2, не B4', async () => {
    nextId += 1;
    now = NOW;
    await actions.start(profile(nextId));
    const userId = await userIdOf(nextId);
    const plan = await testDb.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    await testDb.db
      .insertInto('subscriptions')
      .values({
        user_id: userId,
        plan_id: plan.id,
        provider: 'stars',
        auto_renew: true,
        current_period_start: new Date('2026-10-29T10:00:00Z'),
        current_period_end: new Date('2026-11-28T10:00:00Z'),
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
    now = new Date('2026-11-01T10:00:00Z');
    await actions.start(profile(nextId));
    expect((await outboxOf(userId)).at(-1)).toEqual({
      kind: 'b2',
      priority: 'reply',
      notification: undefined,
    });
  });
});

describe('reply', () => {
  it('кнопки и команды: ответ в outbox на каждое нажатие; триал не начинается', async () => {
    nextId += 1;
    now = NOW;
    await actions.reply(profile(nextId), 'support');
    await actions.reply(profile(nextId), 'support');
    await actions.reply(profile(nextId), 'paysupport');
    const userId = await userIdOf(nextId);
    expect(await outboxOf(userId)).toEqual([
      { kind: 'support', priority: 'reply', notification: undefined },
      { kind: 'support', priority: 'reply', notification: undefined },
      { kind: 'paysupport', priority: 'reply', notification: undefined },
    ]);
    expect(
      await testDb.db
        .selectFrom('users')
        .innerJoin('user_identities', 'user_identities.user_id', 'users.id')
        .select(['users.trial_started_at', 'user_identities.bot_started_at'])
        .where('users.id', '=', userId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ trial_started_at: null, bot_started_at: null });
  });
});

describe('setBlocked', () => {
  it('kicked — bot_blocked_at (время первой блокировки), member — сброс', async () => {
    nextId += 1;
    now = NOW;
    await actions.start(profile(nextId));
    const blockedAt = () =>
      testDb.db
        .selectFrom('user_identities')
        .select('bot_blocked_at')
        .where('external_id', '=', nextId)
        .executeTakeFirstOrThrow()
        .then((row) => row.bot_blocked_at);

    await actions.setBlocked(nextId, true);
    expect(await blockedAt()).toEqual(NOW);
    now = new Date(NOW.getTime() + 60_000);
    await actions.setBlocked(nextId, true);
    expect(await blockedAt()).toEqual(NOW);
    await actions.setBlocked(nextId, false);
    expect(await blockedAt()).toBeNull();
  });

  it('незнакомый пользователь — без ошибки и без записи', async () => {
    nextId += 1;
    await actions.setBlocked(nextId, true);
    expect(
      await testDb.db
        .selectFrom('user_identities')
        .select('id')
        .where('external_id', '=', nextId)
        .execute(),
    ).toEqual([]);
  });
});

describe('channelJoined', () => {
  it('вход в канал по ссылке бота — задача channel.revoke (§7.4)', async () => {
    const link = `https://t.me/+${randomBytes(8).toString('hex')}`;
    await actions.channelJoined({ chatId: -1_003_772_043_383, inviteLink: link, usedBy: 777 });
    expect(
      (await fake.jobs(JOB_QUEUES.channelRevoke)).filter((job) => job.data.invite_link === link),
    ).toEqual([
      {
        name: JOB_QUEUES.channelRevoke,
        data: { chat_id: -1_003_772_043_383, invite_link: link, used_by: 777 },
        options: {},
      },
    ]);
  });
});

describe('seen', () => {
  it('первый раз — false, повтор — true; ключ живёт сутки', async () => {
    const updateId = 900_000_001;
    expect(await actions.seen(updateId)).toBe(false);
    expect(await actions.seen(updateId)).toBe(true);
    expect(await actions.seen(updateId + 1)).toBe(false);
    const ttl = await valkey.ttl(`tg:update:${updateId}`);
    expect(ttl).toBeGreaterThan(UPDATE_SEEN_TTL_S - 60);
    expect(ttl).toBeLessThanOrEqual(UPDATE_SEEN_TTL_S);
  });

  it('Valkey недоступен — апдейт обрабатываем, в логе предупреждение', async () => {
    const log = memoryLogger();
    const broken = createBotActions({
      db: testDb.db,
      boss: fake.boss,
      valkey: { set: () => Promise.reject(new Error('connect ECONNREFUSED')) },
      logger: log.logger,
      now: () => now,
    });
    expect(await broken.seen(900_000_100)).toBe(false);
    expect(log.records()).toEqual([
      expect.objectContaining({
        level: 40,
        updateId: 900_000_100,
        msg: 'bot: дедупликация апдейтов недоступна',
      }),
    ]);
  });
});

describe('кнопки оплаты картой (§7.2, §8.3 п. 3–4; этап 5.2)', () => {
  async function newUser(): Promise<{ externalId: number; userId: string }> {
    nextId += 1;
    now = NOW;
    await actions.reply(profile(nextId), 'support');
    return { externalId: nextId, userId: await userIdOf(nextId) };
  }

  async function fillCheckoutData(userId: string) {
    await testDb.db
      .updateTable('users')
      .set({ email: 'buyer@example.com' })
      .where('id', '=', userId)
      .execute();
    const documents = await loadCurrentDocuments(testDb.db);
    for (const [type, document] of [
      ['offer', 'offer'],
      ['autopay', 'autopay_terms'],
      ['pd_processing', 'pd_consent'],
    ] as const) {
      await testDb.db
        .insertInto('consents')
        .values({
          user_id: userId,
          type,
          document_id: documents.get(document)?.id ?? '',
          text_sha256: 'a'.repeat(64),
          channel: 'miniapp',
        })
        .execute();
    }
  }

  const setCardInBot = (enabled: boolean) =>
    testDb.db.updateTable('app_settings').set({ yookassa_enabled_in_bot: enabled }).execute();
  const releaseCooldown = (userId: string) => valkey.del(`pay:button:${userId}`);
  const linkJobs = async (userId: string) => {
    const rows = await testDb.db
      .selectFrom('payments')
      .select('id')
      .where('user_id', '=', userId)
      .execute();
    const ids = new Set(rows.map((row) => row.id));
    return (await fake.jobs(JOB_QUEUES.yookassaCreateLink))
      .map((job) => job.data)
      .filter((data) => ids.has(String(data.payment_id)));
  };

  it('флаг выключен — disabled, ни ответа, ни платежа', async () => {
    const { externalId, userId } = await newUser();
    await setCardInBot(false);
    expect(await actions.payCard(profile(externalId))).toBe('disabled');
    expect(await linkJobs(userId)).toEqual([]);
    expect((await outboxOf(userId)).map((job) => job.kind)).toEqual(['support']);
  });

  it('нет email или согласий — B4a; есть — строка creating и задача worker, B5 пришлёт он', async () => {
    const { externalId, userId } = await newUser();
    await setCardInBot(true);
    expect(await actions.payCard(profile(externalId))).toBe('b4a');
    expect((await outboxOf(userId)).at(-1)).toEqual({
      kind: 'b4a',
      priority: 'reply',
      notification: undefined,
    });

    await fillCheckoutData(userId);
    await releaseCooldown(userId);
    expect(await actions.payCard(profile(externalId))).toBe('link');
    const [payment] = await testDb.db
      .selectFrom('payments')
      .selectAll()
      .where('user_id', '=', userId)
      .execute();
    expect(payment).toMatchObject({
      provider: 'yookassa',
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'creating',
      provider_payment_id: null,
    });
    expect(payment?.idempotence_key).toMatch(/^bot-[0-9a-f-]{36}$/);
    expect(await linkJobs(userId)).toEqual([{ payment_id: payment?.id }]);
  });

  it('двойное нажатие — busy, второго платежа нет', async () => {
    const { externalId, userId } = await newUser();
    await setCardInBot(true);
    await fillCheckoutData(userId);
    expect(await actions.payCard(profile(externalId))).toBe('link');
    expect(await actions.payCard(profile(externalId))).toBe('busy');
    expect(await linkJobs(userId)).toHaveLength(1);
  });

  it('подписка с автопродлением — B2 вместо ссылки (защита от двойной оплаты)', async () => {
    const { externalId, userId } = await newUser();
    await setCardInBot(true);
    await fillCheckoutData(userId);
    const plan = await testDb.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    await testDb.db
      .insertInto('subscriptions')
      .values({
        user_id: userId,
        plan_id: plan.id,
        provider: 'stars',
        auto_renew: true,
        current_period_start: NOW,
        current_period_end: new Date(NOW.getTime() + 30 * 86_400_000),
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
    expect(await actions.payCard(profile(externalId))).toBe('b2');
    expect((await outboxOf(userId)).at(-1)?.kind).toBe('b2');
    expect(await linkJobs(userId)).toEqual([]);
  });

  it('«Обновить ссылку»: новая строка, прежняя — в цепочке (superseded_by), ссылка — в то же сообщение; прежняя оплачена — B2', async () => {
    const { externalId, userId } = await newUser();
    await setCardInBot(true);
    await fillCheckoutData(userId);
    await actions.payCard(profile(externalId));
    const [first] = await testDb.db
      .selectFrom('payments')
      .select('id')
      .where('user_id', '=', userId)
      .execute();
    await releaseCooldown(userId);
    expect(await actions.payRefresh(profile(externalId), first?.id ?? '', '731')).toBe('link');
    const rows = await testDb.db
      .selectFrom('payments')
      .select(['id', 'superseded_by'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    const second = rows.find((row) => row.id !== first?.id);
    expect(rows.find((row) => row.id === first?.id)?.superseded_by).toBe(second?.id);
    // B5 с новой ссылкой worker поставит правкой сообщения 731 (решение 30.09.2026).
    expect(await linkJobs(userId)).toContainEqual({
      payment_id: second?.id,
      supersedes: first?.id,
      edit_message_id: '731',
    });

    await testDb.db
      .updateTable('payments')
      .set({ status: 'succeeded', paid_at: NOW })
      .where('id', '=', second?.id ?? '')
      .execute();
    await releaseCooldown(userId);
    expect(await actions.payRefresh(profile(externalId), second?.id ?? '')).toBe('b2');
  });
});

describe('Stars: pre_checkout и апдейты (§8.4 п. 2–5; этап 5.4)', () => {
  async function newUser(): Promise<{ externalId: number; userId: string }> {
    nextId += 1;
    now = NOW;
    await actions.reply(profile(nextId), 'support');
    return { externalId: nextId, userId: await userIdOf(nextId) };
  }
  const setStars = (enabled: boolean) =>
    testDb.db.updateTable('app_settings').set({ stars_enabled: enabled }).execute();
  const query = (externalId: number, payload: string, totalAmount = 299, currency = 'XTR') => ({
    externalId,
    payload,
    currency,
    totalAmount,
  });
  const reservations = (userId: string) =>
    testDb.db
      .selectFrom('payments')
      .select(['status', 'kind', 'amount', 'currency', 'stars_payload', 'provider_payment_id'])
      .where('user_id', '=', userId)
      .where('provider', '=', 'stars')
      .orderBy('created_at')
      .execute();
  async function subscribe(userId: string, invoicePayload: string) {
    const plan = await testDb.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    await testDb.db
      .insertInto('subscriptions')
      .values({
        user_id: userId,
        plan_id: plan.id,
        provider: 'stars',
        auto_renew: true,
        current_period_start: NOW,
        current_period_end: new Date(NOW.getTime() + 30 * 86_400_000),
        invoice_payload: invoicePayload,
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
  }

  it('свой счёт по цене тарифа — ok и резерв pre_checkout; повтор того же счёта — ok без второго', async () => {
    const { externalId, userId } = await newUser();
    await setStars(true);
    const payload = starsPayload(userId);
    expect(await actions.preCheckout(query(externalId, payload))).toEqual({ ok: true });
    expect(await actions.preCheckout(query(externalId, payload))).toEqual({ ok: true });
    expect(await reservations(userId)).toEqual([
      {
        status: 'pre_checkout',
        kind: 'initial',
        amount: 299,
        currency: 'XTR',
        stars_payload: payload,
        provider_payment_id: null,
      },
    ]);
  });

  it('чужой счёт, не наш payload, незнакомый пользователь — отказ «другой аккаунт»', async () => {
    const owner = await newUser();
    const payer = await newUser();
    await setStars(true);
    const foreign = { ok: false, error: PRE_CHECKOUT_ERRORS.foreign };
    expect(await actions.preCheckout(query(payer.externalId, starsPayload(owner.userId)))).toEqual(
      foreign,
    );
    expect(await actions.preCheckout(query(payer.externalId, 'sub:not-ours'))).toEqual(foreign);
    expect(await actions.preCheckout(query(999_999_999, starsPayload(owner.userId)))).toEqual(
      foreign,
    );
    expect(await reservations(payer.userId)).toEqual([]);
  });

  it('флаг выключен — отказ; не та цена или валюта — «цена изменилась»', async () => {
    const { externalId, userId } = await newUser();
    await setStars(false);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId)))).toEqual({
      ok: false,
      error: PRE_CHECKOUT_ERRORS.disabled,
    });
    await setStars(true);
    const price = { ok: false, error: PRE_CHECKOUT_ERRORS.price };
    expect(await actions.preCheckout(query(externalId, starsPayload(userId), 1))).toEqual(price);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId), 299, 'RUB'))).toEqual(
      price,
    );
    expect(await reservations(userId)).toEqual([]);
  });

  it('подписка с автопродлением — отказ; счёт этой подписки (продление) — всегда ok, даже с выключенным флагом', async () => {
    const { externalId, userId } = await newUser();
    await setStars(true);
    const subscribed = starsPayload(userId);
    await subscribe(userId, subscribed);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId)))).toEqual({
      ok: false,
      error: PRE_CHECKOUT_ERRORS.subscribed,
    });
    await setStars(false);
    expect(await actions.preCheckout(query(externalId, subscribed))).toEqual({ ok: true });
    expect(await reservations(userId)).toEqual([]);
  });

  it('другой счёт в резерве моложе 10 минут — «оплата уже идёт»; старше — не мешает', async () => {
    const { externalId, userId } = await newUser();
    await setStars(true);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId)))).toEqual({
      ok: true,
    });
    now = new Date(NOW.getTime() + 5 * 60_000);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId)))).toEqual({
      ok: false,
      error: PRE_CHECKOUT_ERRORS.parallel,
    });
    now = new Date(NOW.getTime() + PRE_CHECKOUT_TTL_MS + 60_000);
    expect(await actions.preCheckout(query(externalId, starsPayload(userId)))).toEqual({
      ok: true,
    });
    expect(await reservations(userId)).toHaveLength(2);
  });

  it('два pre_checkout одного пользователя одновременно — один резерв (advisory lock)', async () => {
    const { externalId, userId } = await newUser();
    await setStars(true);
    const answers = await Promise.all([
      actions.preCheckout(query(externalId, starsPayload(userId))),
      actions.preCheckout(query(externalId, starsPayload(userId))),
    ]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers).toContainEqual({ ok: false, error: PRE_CHECKOUT_ERRORS.parallel });
    expect(await reservations(userId)).toHaveLength(1);
  });

  it('starsUpdate — строка webhook_events и задача stars.process_event в одной транзакции', async () => {
    const { externalId, userId } = await newUser();
    const payload = starsPayload(userId);
    await actions.starsUpdate({
      event: 'successful_payment',
      externalId,
      objectId: 'stxCharge-bot-1',
      payload: { invoice_payload: payload, total_amount: 299 },
    });
    const event = await testDb.db
      .selectFrom('webhook_events')
      .selectAll()
      .where('object_id', '=', 'stxCharge-bot-1')
      .executeTakeFirstOrThrow();
    expect(event).toMatchObject({
      provider: 'stars',
      event: 'successful_payment',
      source_ip: null,
      processed_at: null,
      payload: { from_id: externalId, invoice_payload: payload, total_amount: 299 },
    });
    expect((await fake.jobs(JOB_QUEUES.starsProcessEvent)).map((job) => job.data)).toContainEqual({
      event_id: event.id,
    });
  });
});
