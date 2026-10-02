import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JOB_QUEUES } from '@tema/db';
import { testDatabaseUrlFromEnv } from '@tema/db/env';
import { BASKET_QUEUE } from '@tema/marketplaces/basket-service';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, describe, expect, it } from 'vitest';
import type { WorkerConfig } from '../src/config.ts';
import { startWorker } from '../src/worker.ts';

// Интеграционный тест: нужен Postgres из infra/compose.yaml (pnpm infra:up). Сервер —
// TEST_DATABASE_URL из окружения или корневого .env (vitest.config.ts), иначе дефолт dev.
const databaseUrl = testDatabaseUrlFromEnv();
// Одноразовая схема, чтобы параллельные прогоны не мешали друг другу.
const schema = `pgboss_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const logger = pino({ level: 'silent' });

function workerConfig(healthFile?: string): WorkerConfig {
  return { databaseUrl, logLevel: 'silent', healthFile, telegram: undefined, images: undefined };
}

/** Удаляет схему через отдельный экземпляр pg-boss: у worker нет прямой зависимости от pg. */
async function dropSchema(): Promise<void> {
  const cleaner = new PgBoss({
    connectionString: databaseUrl,
    schema,
    supervise: false,
    schedule: false,
    migrate: false,
  });
  cleaner.on('error', () => {});
  await cleaner.start();
  try {
    await cleaner.getDb().executeSql(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    await cleaner.stop({ graceful: false });
  }
}

describe('startWorker', () => {
  afterAll(dropSchema, 30_000);

  it('ставит pg-boss в свою схему и при остановке дожидается активной задачи', async () => {
    const worker = await startWorker({ config: workerConfig(), logger, schema });
    const { boss } = worker;

    expect(await boss.isInstalled()).toBe(true);
    expect(await boss.schemaVersion()).toBeGreaterThan(0);
    expect(await boss.getQueue(BASKET_QUEUE)).toMatchObject({
      retryLimit: 0,
      expireInSeconds: 120,
      retentionSeconds: 120,
    });
    // Очереди созданы при старте, даже без S3 и канала: API и бот могут ставить задачи до
    // появления обработчиков.
    const queues = await boss.getQueues(Object.values(JOB_QUEUES));
    expect(queues.map((queue) => queue.name).sort()).toEqual([
      'access.recompute',
      'avatars.cleanup',
      'avatars.fetch',
      'billing.charge_due',
      'billing.refund',
      'bot.faq',
      'bot.profile_sync',
      'channel.invite',
      'channel.kick',
      'channel.revoke',
      'fx.fetch',
      'images.process',
      'outbox.dispatch',
      'stars.cancel',
      'stars.process_event',
      'stars.reconcile',
      'yookassa.create_link',
      'yookassa.process_event',
      'yookassa.reconcile_daily',
      'yookassa.reconcile_pending',
    ]);

    // Задача «в работе» в момент остановки: graceful stop должен её дождаться.
    await boss.createQueue('test.slow');
    let finished = false;
    const started = new Promise<void>((resolve) => {
      void boss.work('test.slow', { pollingIntervalSeconds: 0.5 }, async () => {
        resolve();
        await new Promise((r) => setTimeout(r, 500));
        finished = true;
      });
    });
    await boss.send('test.slow', {});
    await started;

    const stopped = once(boss, 'stopped');
    await worker.stop();
    await stopped;
    expect(finished).toBe(true);
  }, 30_000);

  it('файл-пульс HEALTH_FILE обновляется, пока pg-boss работает, и замирает после stop()', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tema-worker-health-'));
    const healthFile = join(dir, 'health');
    const mtime = () =>
      stat(healthFile).then(
        (s) => s.mtimeMs,
        () => null,
      );
    try {
      const worker = await startWorker({
        config: workerConfig(healthFile),
        logger,
        schema,
        healthFileIntervalMs: 50,
      });
      expect(worker.isHealthy()).toBe(true);
      await expect.poll(mtime).not.toBeNull();
      const first = await mtime();
      await expect.poll(mtime).toBeGreaterThan(first as number);

      await worker.stop();
      expect(worker.isHealthy()).toBe(false);
      const stopped = await mtime();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await mtime()).toBe(stopped);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
