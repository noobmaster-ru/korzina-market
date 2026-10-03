import { randomUUID } from 'node:crypto';
import { enqueueOutbox, JOB_QUEUES, type OutboxDispatchJob } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import type { SendLimiter } from '@tema/telegram';
import { sql } from 'kysely';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBotFaq } from '../src/bot/faq.ts';
import type { WorkerConfig } from '../src/config.ts';
import { OUTBOX_QUEUE_OPTIONS, registerOutboxDispatch } from '../src/jobs/outbox-dispatch.ts';
import { createTestUser, defaultResult, fakeBotApi, silentLogger } from './bot-helpers.ts';

// outbox.dispatch и bot.faq через настоящий pg-boss (PLAN §7.3, §10; этап 4.6): очередь с
// NOTIFY будит worker сразу, сообщения одному пользователю идут по одному и по порядку,
// B3 ставится ровно один раз. Выборка одна, пачкой (29.09.2026): параллельные выборщики
// отдавали двум сразу сообщения одного пользователя.

let testDb: TestDatabase;
let boss: PgBoss;
const bot = fakeBotApi();
const allowAll: SendLimiter = { acquire: async () => true };
/** Отправки: чат, начало и конец запроса. */
const sends: { chatId: unknown; text: string; start: number; end: number }[] = [];

const config = {
  telegram: undefined,
  messaging: {
    valkeyUrl: 'redis://unused',
    miniAppUrl: 'https://app.example.ru/',
    appDomain: 'example.ru',
  },
} as unknown as WorkerConfig;

beforeAll(async () => {
  testDb = await createTestDatabase();
  boss = new PgBoss({
    connectionString: testDb.connectionString,
    schema: `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`,
    schedule: false,
    useListenNotify: true,
  });
  boss.on('error', () => {});
  await boss.start();
  bot.respond(async (call) => {
    const start = Date.now();
    // Медленный Telegram: параллельные отправки одному пользователю было бы видно по времени.
    await new Promise((resolve) => setTimeout(resolve, 150));
    sends.push({
      chatId: call.payload.chat_id,
      text: String(call.payload.text),
      start,
      end: Date.now(),
    });
    return defaultResult(call);
  });
  await registerOutboxDispatch(
    boss,
    { db: testDb.db, logger: silentLogger, config, telegram: undefined },
    { api: bot.api, limiter: allowAll },
  );
}, 30_000);

afterAll(async () => {
  await boss?.stop({ graceful: false });
  await testDb?.destroy();
}, 30_000);

describe('outbox.dispatch через pg-boss', () => {
  it('очередь с NOTIFY: сообщение уходит сразу, без ожидания опроса (30 с)', async () => {
    expect(await boss.getQueue(JOB_QUEUES.outboxDispatch)).toMatchObject({ notify: true });
    const user = await createTestUser(testDb.db);
    const started = Date.now();
    await testDb.db
      .transaction()
      .execute((trx) =>
        enqueueOutbox(boss, trx, { user_id: user.userId, kind: 'support', priority: 'reply' }),
      );
    await expect.poll(() => sends.length, { timeout: 10_000, interval: 50 }).toBe(1);
    expect(Date.now() - started).toBeLessThan(5_000);
  }, 20_000);

  it('одному пользователю — по одному и по порядку; другому — параллельно', async () => {
    sends.length = 0;
    const a = await createTestUser(testDb.db, { trialEndsAt: new Date(Date.now() + 86_400_000) });
    const b = await createTestUser(testDb.db);
    const jobs: OutboxDispatchJob[] = [
      { user_id: a.userId, kind: 'b2', priority: 'reply' },
      { user_id: a.userId, kind: 'support', priority: 'reply' },
      { user_id: a.userId, kind: 'terms', priority: 'reply' },
      { user_id: b.userId, kind: 'support', priority: 'reply' },
    ];
    // Каждое — своей транзакцией, как у бота и worker: порядок pg-boss — время создания задачи.
    for (const job of jobs) {
      await testDb.db.transaction().execute((trx) => enqueueOutbox(boss, trx, job));
    }
    await expect.poll(() => sends.length, { timeout: 15_000, interval: 50 }).toBe(4);

    const toA = sends.filter((send) => send.chatId === a.chatId);
    expect(toA.map((send) => send.text.slice(0, 20))).toEqual([
      'Информация: Статус п',
      'Если у тебя возникли',
      '<b>Документы Корзины</b>'.slice(0, 20),
    ]);
    for (let i = 1; i < toA.length; i += 1) {
      expect(toA[i]?.start).toBeGreaterThanOrEqual(toA[i - 1]?.end ?? Number.POSITIVE_INFINITY);
    }
  }, 30_000);
});

/** Свой pg-boss (своя схема): задачи ставятся раньше, чем запущен worker. */
async function standaloneBoss(): Promise<{ boss: PgBoss; schema: string }> {
  const schema = `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  const local = new PgBoss({
    connectionString: testDb.connectionString,
    schema,
    schedule: false,
    useListenNotify: true,
  });
  local.on('error', () => {});
  await local.start();
  await local.createQueue(JOB_QUEUES.outboxDispatch, OUTBOX_QUEUE_OPTIONS);
  return { boss: local, schema };
}

describe('outbox.dispatch: одна выборка, пачкой', () => {
  it('задачи ждали запуска worker: одному пользователю — по одному и по порядку', async () => {
    const { boss: local } = await standaloneBoss();
    try {
      const a = await createTestUser(testDb.db, {
        trialEndsAt: new Date(Date.now() + 86_400_000),
      });
      const others = [
        await createTestUser(testDb.db),
        await createTestUser(testDb.db),
        await createTestUser(testDb.db),
      ];
      // Сначала все сообщения A: в первой выборке их три, pg-boss должен взять первое.
      const jobs: OutboxDispatchJob[] = [
        { user_id: a.userId, kind: 'b2', priority: 'reply' },
        { user_id: a.userId, kind: 'support', priority: 'reply' },
        { user_id: a.userId, kind: 'terms', priority: 'reply' },
        ...others.map(
          (user) => ({ user_id: user.userId, kind: 'support', priority: 'reply' }) as const,
        ),
      ];
      for (const job of jobs) {
        await testDb.db.transaction().execute((trx) => enqueueOutbox(local, trx, job));
      }

      const localSends: { chatId: unknown; text: string; start: number; end: number }[] = [];
      const localBot = fakeBotApi();
      localBot.respond(async (call) => {
        const start = Date.now();
        await new Promise((resolve) => setTimeout(resolve, 150));
        localSends.push({
          chatId: call.payload.chat_id,
          text: String(call.payload.text),
          start,
          end: Date.now(),
        });
        return defaultResult(call);
      });
      // Старт worker: раньше четыре выборщика стартовали разом и брали задачи A параллельно.
      await registerOutboxDispatch(
        local,
        { db: testDb.db, logger: silentLogger, config, telegram: undefined },
        { api: localBot.api, limiter: allowAll },
      );
      await expect
        .poll(() => localSends.length, { timeout: 15_000, interval: 50 })
        .toBe(jobs.length);

      const toA = localSends.filter((send) => send.chatId === a.chatId);
      expect(toA.map((send) => send.text.slice(0, 20))).toEqual([
        'Информация: Статус п',
        'Если у тебя возникли',
        '<b>Документы Корзины</b>'.slice(0, 20),
      ]);
      for (let i = 1; i < toA.length; i += 1) {
        expect(toA[i]?.start).toBeGreaterThanOrEqual(toA[i - 1]?.end ?? Number.POSITIVE_INFINITY);
      }
      // Другим пользователям — параллельно с A: общая очередь не выстроилась в одну линию.
      const firstA = toA[0];
      expect(
        localSends.some(
          (send) =>
            send.chatId !== a.chatId &&
            firstA !== undefined &&
            send.start < firstA.end &&
            firstA.start < send.end,
        ),
      ).toBe(true);
    } finally {
      await local.stop({ graceful: false });
    }
  }, 30_000);

  it('зависшая отправка не валит пачку: соседи уходят один раз, зависшая — на повтор', async () => {
    const { boss: local, schema } = await standaloneBoss();
    let release: () => void = () => {};
    const hung = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const stuck = await createTestUser(testDb.db);
      const neighbours = [await createTestUser(testDb.db), await createTestUser(testDb.db)];
      for (const user of [stuck, ...neighbours]) {
        await testDb.db
          .transaction()
          .execute((trx) =>
            enqueueOutbox(local, trx, { user_id: user.userId, kind: 'support', priority: 'reply' }),
          );
      }
      const sentTo: unknown[] = [];
      const localBot = fakeBotApi();
      localBot.respond(async (call) => {
        // Первая отправка `stuck` висит дольше срока попытки (сеть, ретранслятор).
        if (call.payload.chat_id === stuck.chatId) await hung;
        sentTo.push(call.payload.chat_id);
        return defaultResult(call);
      });
      await registerOutboxDispatch(
        local,
        { db: testDb.db, logger: silentLogger, config, telegram: undefined },
        { api: localBot.api, limiter: allowAll, attemptTimeoutMs: 300 },
      );

      const states = async () => {
        const { rows } = await sql<{ user_id: string; state: string }>`
          SELECT data->>'user_id' AS user_id, state::text AS state
          FROM ${sql.raw(`${schema}.job`)}
          WHERE name = ${JOB_QUEUES.outboxDispatch}
        `.execute(testDb.db);
        return new Map(rows.map((row) => [row.user_id, row.state]));
      };
      await expect
        .poll(async () => (await states()).get(stuck.userId), { timeout: 10_000, interval: 50 })
        .toBe('retry');
      const after = await states();
      for (const user of neighbours) expect(after.get(user.userId)).toBe('completed');
      expect(sentTo.filter((chat) => chat !== stuck.chatId).sort()).toEqual(
        neighbours.map((user) => user.chatId).sort(),
      );
    } finally {
      release();
      await local.stop({ graceful: false });
    }
  }, 30_000);
});

describe('bot.faq', () => {
  it('B3 ставится ровно один раз: вторая задача и повтор ничего не ставят', async () => {
    sends.length = 0;
    const user = await createTestUser(testDb.db, {
      trialEndsAt: new Date(Date.now() + 86_400_000),
    });
    const faqCtx = { db: testDb.db, boss, logger: silentLogger, now: () => new Date() };
    expect(await runBotFaq(faqCtx, { user_id: user.userId })).toEqual({ status: 'queued' });
    expect(await runBotFaq(faqCtx, { user_id: user.userId })).toEqual({
      status: 'skipped',
      reason: 'already_sent',
    });
    // Отметку worker пишет после ответа Telegram — ждём её, а не только отправку.
    const sentAt = () =>
      testDb.db
        .selectFrom('notifications_sent')
        .select('sent_at')
        .where('user_id', '=', user.userId)
        .where('kind', '=', 'b3')
        .where('ref', '=', 'faq')
        .executeTakeFirst();
    await expect
      .poll(async () => (await sentAt())?.sent_at, { timeout: 10_000, interval: 50 })
      .toBeInstanceOf(Date);
    expect(sends).toHaveLength(1);
    expect(sends[0]?.text).toContain('<b>Ответы на частые вопросы</b>');
    const faqSent = await testDb.db
      .selectFrom('users')
      .select('faq_sent_at')
      .where('id', '=', user.userId)
      .executeTakeFirstOrThrow();
    expect(faqSent.faq_sent_at).not.toBeNull();
    expect(await runBotFaq(faqCtx, { user_id: randomUUID() })).toEqual({
      status: 'skipped',
      reason: 'no_user',
    });
  }, 20_000);
});
