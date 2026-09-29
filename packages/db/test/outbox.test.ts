import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enqueueOutbox, JOB_QUEUES, type PgBossSender } from '../src/jobs.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Постановка сообщений бота (этап 4.6): строка notifications_sent и задача outbox.dispatch —
// одной транзакцией. pg-boss подменён: задача пишется в таблицу теста ТЕМ ЖЕ исполнителем SQL.

const UUIDV7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let testDb: TestDatabase;
let userId: string;
const sent: { name: string; options: Record<string, unknown> }[] = [];

const boss: PgBossSender = {
  async send(name, data, options) {
    const { rows } = await options.db.executeSql(
      'INSERT INTO test_jobs (name, data) VALUES ($1, $2::jsonb) RETURNING id::text',
      [name, JSON.stringify(data)],
    );
    const { db: _db, ...rest } = options;
    sent.push({ name, options: rest });
    return (rows[0] as { id: string }).id;
  },
};

async function jobs() {
  const { rows } = await sql<{
    data: { kind: string };
  }>`SELECT data FROM test_jobs ORDER BY id`.execute(testDb.db);
  return rows.map((row) => row.data.kind);
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  await sql`CREATE TABLE test_jobs (id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL)`.execute(
    testDb.db,
  );
  const user = await testDb.db
    .insertInto('users')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  userId = user.id;
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(async () => {
  sent.length = 0;
  await sql`TRUNCATE test_jobs`.execute(testDb.db);
  await testDb.db.deleteFrom('notifications_sent').execute();
});

describe('enqueueOutbox', () => {
  it('уведомление ставится один раз: вторая постановка — false и без задачи', async () => {
    const job = {
      user_id: userId,
      kind: 'b1',
      priority: 'reply',
      notification: { kind: 'b1', ref: 'trial' },
    } as const;
    expect(await testDb.db.transaction().execute((trx) => enqueueOutbox(boss, trx, job))).toBe(
      true,
    );
    expect(await testDb.db.transaction().execute((trx) => enqueueOutbox(boss, trx, job))).toBe(
      false,
    );
    expect(await jobs()).toEqual(['b1']);
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        options: { id: expect.stringMatching(UUIDV7), priority: 30, group: { id: userId } },
      },
    ]);
  });

  it('id задачи — uuidv7 из БД: растёт в порядке постановки (из группы pg-boss берёт меньший)', async () => {
    for (const kind of ['b2', 'support', 'terms'] as const) {
      await testDb.db
        .transaction()
        .execute((trx) => enqueueOutbox(boss, trx, { user_id: userId, kind, priority: 'reply' }));
    }
    const ids = sent.map((item) => String(item.options.id));
    for (const id of ids) expect(id).toMatch(UUIDV7);
    expect(new Set(ids).size).toBe(3);
    expect([...ids].sort()).toEqual(ids);
  });

  it('без уведомления — каждый раз; приоритет по виду отправки', async () => {
    await testDb.db.transaction().execute(async (trx) => {
      await enqueueOutbox(boss, trx, { user_id: userId, kind: 'support', priority: 'reply' });
    });
    await testDb.db.transaction().execute(async (trx) => {
      await enqueueOutbox(boss, trx, { user_id: userId, kind: 'b3', priority: 'background' });
    });
    expect(await jobs()).toEqual(['support', 'b3']);
    expect(sent.map((item) => item.options.priority)).toEqual([30, 10]);
  });

  it('откат транзакции убирает и строку уведомления, и задачу', async () => {
    await expect(
      testDb.db.transaction().execute(async (trx) => {
        await enqueueOutbox(boss, trx, {
          user_id: userId,
          kind: 'b4',
          priority: 'background',
          notification: { kind: 'b4', ref: '2026-10-29T00:00:00.000Z' },
        });
        throw new Error('откат');
      }),
    ).rejects.toThrow('откат');
    expect(await jobs()).toEqual([]);
    expect(await testDb.db.selectFrom('notifications_sent').selectAll().execute()).toEqual([]);
  });

  it('covers: сообщение закрывает и другие уведомления — их строки ставятся вместе с ним', async () => {
    const link = 'https://t.me/+covered';
    // Ссылка уже была поставлена отдельным сообщением — строка не мешает.
    await testDb.db
      .insertInto('notifications_sent')
      .values({ user_id: userId, kind: 'invite', ref: 'https://t.me/+old' })
      .execute();
    const job = {
      user_id: userId,
      kind: 'b6',
      priority: 'transactional',
      notification: { kind: 'b6', ref: 'payment-1' },
      covers: [
        { kind: 'invite', ref: link },
        { kind: 'invite', ref: 'https://t.me/+old' },
      ],
      invite_link: link,
    } as const;
    expect(await testDb.db.transaction().execute((trx) => enqueueOutbox(boss, trx, job))).toBe(
      true,
    );
    const rows = await testDb.db
      .selectFrom('notifications_sent')
      .select(['kind', 'ref'])
      .orderBy('kind')
      .orderBy('ref')
      .execute();
    expect(rows).toEqual([
      { kind: 'b6', ref: 'payment-1' },
      { kind: 'invite', ref: link },
      { kind: 'invite', ref: 'https://t.me/+old' },
    ]);
    // Повтор того же B6 — без задачи и без новых строк.
    expect(await testDb.db.transaction().execute((trx) => enqueueOutbox(boss, trx, job))).toBe(
      false,
    );
    expect(await jobs()).toEqual(['b6']);
  });

  it('вне транзакции — ошибка', async () => {
    await expect(
      enqueueOutbox(boss, testDb.db, { user_id: userId, kind: 'terms', priority: 'reply' }),
    ).rejects.toThrow('только внутри транзакции');
  });
});
