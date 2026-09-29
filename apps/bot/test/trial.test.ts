import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTrialIfNew } from '../src/trial.ts';
import { type BotUserProfile, upsertBotUser } from '../src/users.ts';
import { createFakeBoss, type FakeBoss } from './db-helpers.ts';

// Пользователь по апдейту и старт триала (PLAN §7.4, §8.1, §18 п. 9; этапы 4.3, 4.5) на настоящем
// PostgreSQL. pg-boss подменён: задачи — в таблице теста, в той же транзакции.

const NOW = new Date('2026-09-29T10:00:00Z');
let testDb: TestDatabase;
let fake: FakeBoss;
let nextId = 700_000;

const profile = (externalId: number): BotUserProfile => ({
  platform: 'telegram',
  externalId,
  username: 'buyer',
  firstName: 'Покупатель',
  lastName: null,
  languageCode: 'ru',
});

beforeAll(async () => {
  testDb = await createTestDatabase();
  fake = await createFakeBoss(testDb);
});

afterAll(async () => {
  await testDb?.destroy();
});

describe('upsertBotUser', () => {
  it('новый пользователь: identity с первым запуском бота и правом писать', async () => {
    nextId += 1;
    const user = await upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true });
    expect(user.created).toBe(true);
    expect(
      await testDb.db
        .selectFrom('user_identities')
        .select([
          'external_id',
          'username',
          'bot_started_at',
          'allows_write_to_pm',
          'bot_blocked_at',
        ])
        .where('id', '=', user.identityId)
        .executeTakeFirstOrThrow(),
    ).toEqual({
      external_id: nextId,
      username: 'buyer',
      bot_started_at: NOW,
      allows_write_to_pm: true,
      bot_blocked_at: null,
    });
  });

  it('пользователь из Mini App: тот же users.id; первый /start запоминается один раз; блокировка снята', async () => {
    nextId += 1;
    const fromApp = await testDb.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    await testDb.db
      .insertInto('user_identities')
      .values({
        user_id: fromApp.id,
        platform: 'telegram',
        external_id: nextId,
        bot_blocked_at: new Date('2026-09-01T00:00:00Z'),
      })
      .execute();
    const later = new Date(NOW.getTime() + 60_000);
    const first = await upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true });
    const second = await upsertBotUser(testDb.db, profile(nextId), { now: later, started: true });
    const callback = await upsertBotUser(
      testDb.db,
      { ...profile(nextId), username: 'renamed' },
      { now: later, started: false },
    );
    expect([first.userId, second.userId, callback.userId]).toEqual([
      fromApp.id,
      fromApp.id,
      fromApp.id,
    ]);
    expect(first.created).toBe(false);
    expect(
      await testDb.db
        .selectFrom('user_identities')
        .select(['bot_started_at', 'bot_blocked_at', 'username'])
        .where('external_id', '=', nextId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ bot_started_at: NOW, bot_blocked_at: null, username: 'renamed' });
  });

  it('одновременные апдейты одного человека — один пользователь', async () => {
    nextId += 1;
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true }),
      ),
    );
    expect(new Set(results.map((result) => result.userId)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
  });
});

describe('startTrialIfNew', () => {
  it('первый /start: месяц доступа, B1 в outbox с учётом и FAQ через faq_delay_s', async () => {
    nextId += 1;
    const { userId } = await upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true });
    expect(
      await startTrialIfNew({ db: testDb.db, boss: fake.boss, now: () => NOW }, userId),
    ).toEqual({
      started: true,
      trialEndsAt: new Date('2026-10-29T10:00:00Z'),
    });
    expect(
      await testDb.db
        .selectFrom('users')
        .select(['trial_started_at', 'trial_ends_at', 'access_state', 'access_state_changed_at'])
        .where('id', '=', userId)
        .executeTakeFirstOrThrow(),
    ).toEqual({
      trial_started_at: NOW,
      trial_ends_at: new Date('2026-10-29T10:00:00Z'),
      access_state: 'trial',
      access_state_changed_at: NOW,
    });
    const outbox = (await fake.jobs(JOB_QUEUES.outboxDispatch)).filter(
      (job) => job.data.user_id === userId,
    );
    expect(outbox).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: userId,
          kind: 'b1',
          priority: 'reply',
          notification: { kind: 'b1', ref: 'trial' },
        },
        // id — uuidv7 из БД (`enqueueOutbox`): порядок сообщений пользователя в пачке worker.
        options: {
          id: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          ),
          priority: 30,
          group: { id: userId },
        },
      },
    ]);
    const faq = (await fake.jobs(JOB_QUEUES.botFaq)).filter((job) => job.data.user_id === userId);
    expect(faq).toEqual([
      {
        name: JOB_QUEUES.botFaq,
        data: { user_id: userId },
        options: { startAfter: 660, singletonKey: `faq:${userId}` },
      },
    ]);
    // Ссылка в канал (§7.4): доступ появился — задача в той же транзакции.
    const invite = (await fake.jobs(JOB_QUEUES.channelInvite)).filter(
      (job) => job.data.user_id === userId,
    );
    expect(invite).toEqual([
      { name: JOB_QUEUES.channelInvite, data: { user_id: userId }, options: {} },
    ]);
  });

  it('двойной /start, в том числе одновременно: один триал и одно B1 (§18 п. 9)', async () => {
    nextId += 1;
    const { userId } = await upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true });
    const ctx = { db: testDb.db, boss: fake.boss, now: () => NOW };
    const results = await Promise.all([startTrialIfNew(ctx, userId), startTrialIfNew(ctx, userId)]);
    expect(results.filter((result) => result.started)).toHaveLength(1);
    expect(await startTrialIfNew(ctx, userId)).toEqual({ started: false });
    const b1 = (await fake.jobs(JOB_QUEUES.outboxDispatch)).filter(
      (job) => job.data.user_id === userId && job.data.kind === 'b1',
    );
    expect(b1).toHaveLength(1);
    expect(
      (await fake.jobs(JOB_QUEUES.channelInvite)).filter((job) => job.data.user_id === userId),
    ).toHaveLength(1);
    expect(
      await testDb.db
        .selectFrom('notifications_sent')
        .selectAll()
        .where('user_id', '=', userId)
        .execute(),
    ).toHaveLength(1);
  });

  it('триал выключен в админке (trial_days = 0) — не стартует', async () => {
    nextId += 1;
    const { userId } = await upsertBotUser(testDb.db, profile(nextId), { now: NOW, started: true });
    await testDb.db
      .updateTable('plans')
      .set({ trial_days: 0 })
      .where('is_active', '=', true)
      .execute();
    try {
      expect(
        await startTrialIfNew({ db: testDb.db, boss: fake.boss, now: () => NOW }, userId),
      ).toEqual({ started: false });
    } finally {
      await testDb.db
        .updateTable('plans')
        .set({ trial_days: 30 })
        .where('is_active', '=', true)
        .execute();
    }
  });
});
