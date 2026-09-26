import { setTimeout as sleep } from 'node:timers/promises';
import type { Database } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import type { PlatformIdentity } from '@tema/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { upsertUserByIdentity } from '../src/users.ts';

let testDb: TestDatabase;
let db: Database;
let nextExternalId = 5_000_000;

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.destroy();
});

function identity(overrides: Partial<PlatformIdentity> = {}): PlatformIdentity {
  nextExternalId += 1;
  return {
    platform: 'telegram',
    externalId: nextExternalId,
    username: `u${nextExternalId}`,
    firstName: 'Имя',
    lastName: null,
    languageCode: 'ru',
    allowsWriteToPm: true,
    authDate: new Date(),
    launchDataHash: 'x'.repeat(64),
    ...overrides,
  };
}

async function countUsers(): Promise<number> {
  const row = await db
    .selectFrom('users')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Ждёт, пока какой-то запрос в тестовой БД встанет в ожидание блокировки. */
async function waitForLockWait(): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const row = await db
      .withTables<{ pg_stat_activity: { datname: string; wait_event_type: string | null } }>()
      .selectFrom('pg_stat_activity')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('datname', '=', testDb.name)
      .where('wait_event_type', '=', 'Lock')
      .executeTakeFirstOrThrow();
    if (Number(row.n) > 0) return;
    await sleep(20);
  }
  throw new Error('upsert так и не встал в ожидание блокировки');
}

/**
 * Параллельный первый вход, разыгранный детерминированно: «чужая» транзакция вставила
 * users + identity и ещё не закоммитилась, наш upsert упирается в UNIQUE(platform, external_id).
 */
async function raceWithForeignTransaction(outcome: 'commit' | 'rollback') {
  const input = identity();
  const trx = await db.startTransaction().execute();
  let finished = false;
  try {
    const foreignUser = await trx
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('user_identities')
      .values({ user_id: foreignUser.id, platform: 'telegram', external_id: input.externalId })
      .execute();

    const usersBefore = await countUsers();
    const pending = upsertUserByIdentity(db, input);
    await waitForLockWait();
    await (outcome === 'commit' ? trx.commit() : trx.rollback()).execute();
    finished = true;

    const result = await pending;
    return { result, foreignUserId: foreignUser.id, usersBefore, input };
  } finally {
    if (!finished) await trx.rollback().execute();
  }
}

describe('upsertUserByIdentity', () => {
  it('создаёт пользователя и identity, повторный вызов обновляет профиль', async () => {
    const first = identity();
    const created = await upsertUserByIdentity(db, first);
    expect(created.created).toBe(true);
    expect(created.currency).toBe('RUB');

    const updated = await upsertUserByIdentity(db, {
      ...first,
      username: null,
      lastName: 'Новая',
      allowsWriteToPm: false,
    });
    expect(updated.created).toBe(false);
    expect(updated.id).toBe(created.id);
    expect(updated.identity).toMatchObject({
      username: null,
      lastName: 'Новая',
      allowsWriteToPm: false,
    });
  });

  it('allowsWriteToPm = null (платформа не сообщает) не затирает сохранённый флаг', async () => {
    const input = identity({ allowsWriteToPm: true });
    await upsertUserByIdentity(db, input);
    const again = await upsertUserByIdentity(db, { ...input, allowsWriteToPm: null });
    expect(again.identity.allowsWriteToPm).toBe(true);
  });

  it('гонка: чужая транзакция закоммитилась — берём её пользователя, свой откатываем', async () => {
    const { result, foreignUserId, usersBefore, input } =
      await raceWithForeignTransaction('commit');
    expect(result.id).toBe(foreignUserId);
    expect(result.created).toBe(false);
    // Повтор обновил профиль identity, созданной «чужой» транзакцией.
    expect(result.identity.username).toBe(input.username);
    // usersBefore посчитан другим соединением до коммита и «чужую» строку не видел:
    // +1 — это она, наша строка users откачена.
    expect(await countUsers()).toBe(usersBefore + 1);
  });

  it('гонка: чужая транзакция откатилась — создаём своего пользователя', async () => {
    const { result, foreignUserId, usersBefore } = await raceWithForeignTransaction('rollback');
    expect(result.id).not.toBe(foreignUserId);
    expect(result.created).toBe(true);
    // «Чужая» строка откатилась, +1 — наш пользователь.
    expect(await countUsers()).toBe(usersBefore + 1);
  });

  it('много параллельных первых входов — один пользователь', async () => {
    const input = identity();
    const usersBefore = await countUsers();
    const results = await Promise.all(
      Array.from({ length: 16 }, () => upsertUserByIdentity(db, input)),
    );
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await countUsers()).toBe(usersBefore + 1);
  });
});
