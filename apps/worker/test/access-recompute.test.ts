import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recomputeUserAccess, sweepAccess } from '../src/access/recompute.ts';
import type { WorkerConfig } from '../src/config.ts';
import { ACCESS_RECOMPUTE_CRON, registerAccessRecompute } from '../src/jobs/access-recompute.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// access.recompute (PLAN §7.4, §8.1, §10, §18 п. 9; этапы 4.3, 4.5) на настоящем PostgreSQL:
// переходы access_state, B4 один раз на окончание доступа, задачи канала, обход по расписанию.
// pg-boss для постановки подменён записью задач; регистрация очереди — через настоящий pg-boss.

const NOW = new Date('2026-10-29T12:00:00Z');
let testDb: TestDatabase;

const outbox: { user_id: string; kind: string; notification?: { kind: string; ref: string } }[] =
  [];
/** Задачи канала (§7.4): очередь и пользователь. */
const channel: { queue: string; user_id: string }[] = [];
const boss: PgBossSender = {
  async send(name, data) {
    if (name === JOB_QUEUES.outboxDispatch) outbox.push(data as (typeof outbox)[number]);
    if (name === JOB_QUEUES.channelInvite || name === JOB_QUEUES.channelKick) {
      channel.push({ queue: name, user_id: (data as { user_id: string }).user_id });
    }
    return randomUUID();
  },
};
const ctx = () => ({ db: testDb.db, boss, logger: silentLogger, now: () => NOW });

async function stateOf(userId: string) {
  const row = await testDb.db
    .selectFrom('users')
    .select(['access_state', 'access_state_changed_at'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return row;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(() => {
  outbox.length = 0;
  channel.length = 0;
});

describe('recomputeUserAccess', () => {
  it('триал кончился: inactive и B4 с концом доступа; повтор — без второго B4 (§18 п. 9)', async () => {
    const ended = new Date('2026-10-29T09:30:00Z');
    const user = await createTestUser(testDb.db, { trialEndsAt: ended });
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'trial' })
      .where('id', '=', user.userId)
      .execute();

    expect(await recomputeUserAccess(ctx(), user.userId)).toEqual({
      userId: user.userId,
      from: 'trial',
      to: 'inactive',
    });
    expect(await stateOf(user.userId)).toEqual({
      access_state: 'inactive',
      access_state_changed_at: NOW,
    });
    expect(outbox).toEqual([
      {
        user_id: user.userId,
        kind: 'b4',
        priority: 'background',
        notification: { kind: 'b4', ref: ended.toISOString() },
      },
    ]);
    // Удалить из канала (§7.4) — в той же транзакции.
    expect(channel).toEqual([{ queue: JOB_QUEUES.channelKick, user_id: user.userId }]);
    expect(await recomputeUserAccess(ctx(), user.userId)).toBeNull();
    expect(outbox).toHaveLength(1);
    expect(channel).toHaveLength(1);

    // Та же строка уведомления, если бы состояние вернули руками, — B4 второй раз не ставится.
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'trial' })
      .where('id', '=', user.userId)
      .execute();
    await recomputeUserAccess(ctx(), user.userId);
    expect(outbox).toHaveLength(1);
  });

  it('доступ появился — trial без B4 и ссылка в канал; нет пользователя — null', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: new Date('2026-11-01T00:00:00Z') });
    expect(await recomputeUserAccess(ctx(), user.userId)).toMatchObject({
      from: 'inactive',
      to: 'trial',
    });
    expect(outbox).toEqual([]);
    expect(channel).toEqual([{ queue: JOB_QUEUES.channelInvite, user_id: user.userId }]);
    expect(await recomputeUserAccess(ctx(), randomUUID())).toBeNull();
  });
});

describe('sweepAccess', () => {
  it('находит только тех, у кого доступ кончился по времени', async () => {
    const expired = await createTestUser(testDb.db, {
      trialEndsAt: new Date('2026-10-29T11:00:00Z'),
    });
    const active = await createTestUser(testDb.db, {
      trialEndsAt: new Date('2026-10-30T00:00:00Z'),
    });
    await testDb.db
      .updateTable('users')
      .set({ access_state: 'trial' })
      .where('id', 'in', [expired.userId, active.userId])
      .execute();
    const result = await sweepAccess(ctx());
    expect(result.changed).toBeGreaterThanOrEqual(1);
    expect((await stateOf(expired.userId)).access_state).toBe('inactive');
    expect((await stateOf(active.userId)).access_state).toBe('trial');
    expect(outbox.map((job) => job.user_id)).toContain(expired.userId);
    expect(outbox.map((job) => job.user_id)).not.toContain(active.userId);
    // Второй обход — уже нечего менять.
    outbox.length = 0;
    expect(await sweepAccess(ctx())).toEqual({ changed: 0 });
    expect(outbox).toEqual([]);
  });
});

describe('registerAccessRecompute', () => {
  it('очередь и обход каждые 5 минут по UTC', async () => {
    const pgBoss = new PgBoss({
      connectionString: testDb.connectionString,
      schema: `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`,
      schedule: false,
    });
    pgBoss.on('error', () => {});
    await pgBoss.start();
    try {
      await registerAccessRecompute(pgBoss, {
        db: testDb.db,
        logger: silentLogger,
        config: {} as WorkerConfig,
        telegram: undefined,
      });
      expect(await pgBoss.getSchedule(JOB_QUEUES.accessRecompute)).toMatchObject({
        cron: ACCESS_RECOMPUTE_CRON,
        timezone: 'UTC',
        options: { missed: 'once' },
      });
      // Задача по событию: пересчёт пользователя через очередь.
      const user = await createTestUser(testDb.db, {
        trialEndsAt: new Date(Date.now() + 86_400_000),
      });
      await pgBoss.send(JOB_QUEUES.accessRecompute, { user_id: user.userId });
      await expect
        .poll(async () => (await stateOf(user.userId)).access_state, {
          timeout: 15_000,
          interval: 200,
        })
        .toBe('trial');
    } finally {
      await pgBoss.stop({ graceful: false });
    }
  }, 30_000);
});
