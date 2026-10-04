import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type BotUserProfile, upsertBotUser } from '../src/users.ts';

// Пользователь по апдейту без бесплатного доступа (PLAN §7.4, §8.1, §18 п. 9; этапы 4.3, 4.5) на настоящем
// PostgreSQL. pg-boss подменён: задачи — в таблице теста, в той же транзакции.

const NOW = new Date('2026-09-29T10:00:00Z');
let testDb: TestDatabase;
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
