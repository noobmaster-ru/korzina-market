import type { JobSendOptions, PgBossSender } from '@tema/db';
import type { TestDatabase } from '@tema/db/testing';
import { sql } from 'kysely';

// pg-boss в тестах бота: задачи пишутся в таблицу теста ТЕМ ЖЕ исполнителем SQL, что получил бы
// pg-boss (как в apps/api/test/admin/helpers.ts) — видно, что они в транзакции изменения.

export interface QueuedJob {
  readonly name: string;
  readonly data: Record<string, unknown>;
  readonly options: Omit<JobSendOptions, 'db'>;
}

export interface FakeBoss {
  readonly boss: PgBossSender;
  jobs(name?: string): Promise<QueuedJob[]>;
}

export async function createFakeBoss(testDb: TestDatabase): Promise<FakeBoss> {
  await sql`
    CREATE TABLE IF NOT EXISTS test_jobs (
      id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL, options jsonb NOT NULL
    )
  `.execute(testDb.db);
  return {
    boss: {
      async send(name, data, options) {
        const { db, ...rest } = options;
        const { rows } = await db.executeSql(
          'INSERT INTO test_jobs (name, data, options) VALUES ($1, $2::jsonb, $3::jsonb) RETURNING id::text',
          [name, JSON.stringify(data), JSON.stringify(rest)],
        );
        return (rows[0] as { id: string }).id;
      },
    },
    async jobs(name) {
      const { rows } = await sql<QueuedJob>`
        SELECT name, data, options FROM test_jobs
        WHERE ${name === undefined ? sql`true` : sql`name = ${name}`}
        ORDER BY id
      `.execute(testDb.db);
      return rows;
    },
  };
}
