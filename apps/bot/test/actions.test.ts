import { randomBytes } from 'node:crypto';
import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { Redis } from 'iovalkey';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type BotActions, createBotActions, UPDATE_SEEN_TTL_S } from '../src/actions.ts';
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
