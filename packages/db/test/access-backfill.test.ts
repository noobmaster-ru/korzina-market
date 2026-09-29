import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigrator, migrateToLatest } from '../src/migrate.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// 20260929130000_access_state_backfill: триалы, выданные SQL-запросом до этапа 4 (staging),
// получают `access_state = 'trial'`, иначе access.recompute не заметил бы их окончания.

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase({ migrate: false });
  const moved = await createMigrator(testDb.db).migrateTo('20260929120000_notifications');
  expect(moved.error).toBeUndefined();
});

afterAll(async () => {
  await testDb?.destroy();
});

describe('миграция 20260929130000_access_state_backfill', () => {
  it('идущий триал — trial; закончившийся и не начатый — inactive', async () => {
    const day = 86_400_000;
    const insert = (started: Date | null, ends: Date | null) =>
      testDb.db
        .insertInto('users')
        .values({ trial_started_at: started, trial_ends_at: ends })
        .returning('id')
        .executeTakeFirstOrThrow();
    const now = Date.now();
    const running = await insert(new Date(now - day), new Date(now + 29 * day));
    const ended = await insert(new Date(now - 31 * day), new Date(now - day));
    const never = await insert(null, null);

    await migrateToLatest(testDb.db);

    const states = await testDb.db.selectFrom('users').select(['id', 'access_state']).execute();
    const stateOf = (id: string) => states.find((row) => row.id === id)?.access_state;
    expect(stateOf(running.id)).toBe('trial');
    expect(stateOf(ended.id)).toBe('inactive');
    expect(stateOf(never.id)).toBe('inactive');
  });
});
