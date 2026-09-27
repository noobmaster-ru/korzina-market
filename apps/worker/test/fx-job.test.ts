import { readFileSync } from 'node:fs';
import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FetchFn } from '../src/fx/http.ts';
import { FX_FETCH_CRON, registerFxFetch } from '../src/jobs/fx-fetch.ts';

// Регистрация fx.fetch в pg-boss (PLAN §10): расписание раз в час, обработчик и внеочередная
// задача при старте без свежего курса. Сеть подменена, БД и схема pg-boss одноразовые.

const CBR_BYTES = readFileSync(
  new URL('fixtures/fx/cbr-xml-daily-2026-09-26.xml', import.meta.url),
);
const NOW = new Date('2026-09-26T21:30:00Z');
const logger = pino({ level: 'silent' });

const calls: string[] = [];
const fakeFetch: FetchFn = async (input) => {
  calls.push(String(input));
  return new Response(new Uint8Array(CBR_BYTES), {
    headers: { 'content-type': 'application/xml; charset=windows-1251' },
  });
};

let testDb: TestDatabase;
let boss: PgBoss;

beforeAll(async () => {
  testDb = await createTestDatabase();
  // Без cron-монитора: задачу по расписанию тест не ждёт, а случайный запуск в :00 не мешает.
  boss = new PgBoss({
    connectionString: testDb.connectionString,
    schema: 'pgboss',
    schedule: false,
  });
  boss.on('error', () => {});
  await boss.start();
}, 30_000);

afterAll(async () => {
  await boss?.stop({ graceful: false });
  await testDb?.destroy();
}, 30_000);

describe('registerFxFetch', () => {
  it('курса нет — при старте одна задача, обработчик пишет курс ЦБ в fx_rates', async () => {
    await registerFxFetch(boss, { db: testDb.db, logger }, { fetch: fakeFetch, now: () => NOW });

    await expect
      .poll(() => testDb.db.selectFrom('fx_rates').select(['source', 'date', 'rate']).execute(), {
        timeout: 20_000,
        interval: 250,
      })
      .toEqual([{ source: 'cbr', date: '2026-09-26', rate: '5.239305' }]);
    expect(calls).toEqual(['https://www.cbr.ru/scripts/XML_daily.asp?date_req=27/09/2026']);

    await expect
      .poll(async () => (await boss.findJobs(JOB_QUEUES.fxFetch)).map((job) => job.state), {
        timeout: 10_000,
      })
      .toEqual(['completed']);
  }, 40_000);

  it('расписание: каждый час по UTC, одна задача за пропущенные часы, повторы при сбое', async () => {
    const schedule = await boss.getSchedule(JOB_QUEUES.fxFetch);
    expect(schedule).toMatchObject({
      name: 'fx.fetch',
      cron: FX_FETCH_CRON,
      timezone: 'UTC',
      options: { missed: 'once', retryLimit: 3, retryBackoff: true, expireInSeconds: 120 },
    });
    expect(await boss.getSchedules(JOB_QUEUES.fxFetch)).toHaveLength(1);
  });

  it('повторный старт со свежим курсом не ставит задачу и не дублирует расписание', async () => {
    await registerFxFetch(boss, { db: testDb.db, logger }, { fetch: fakeFetch, now: () => NOW });

    expect(await boss.findJobs(JOB_QUEUES.fxFetch)).toHaveLength(1);
    expect(await boss.getSchedules(JOB_QUEUES.fxFetch)).toHaveLength(1);
  });
});
