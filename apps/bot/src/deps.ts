import { createDb, type Database, JOB_QUEUES } from '@tema/db';
import { Redis } from 'iovalkey';
import { PgBoss } from 'pg-boss';
import { type BotActions, createBotActions } from './actions.ts';
import type { BotConfig } from './config.ts';
import type { Logger } from './logger.ts';

// Зависимости сценариев бота для main.ts (этап 4.4): пул БД, pg-boss для постановки задач
// outbox в транзакции изменения и Valkey для дедупликации апдейтов.

export interface BotDeps {
  readonly actions: BotActions;
  /** Закрыть после остановки runner: апдейты в работе ещё пишут в БД и Valkey. */
  close(): Promise<void>;
}

/** Схема pg-boss — общая с apps/worker и apps/api. */
const PGBOSS_SCHEMA = 'pgboss';

export async function createBotDeps(config: BotConfig, logger: Logger): Promise<BotDeps> {
  const db: Database = createDb({
    connectionString: config.databaseUrl,
    applicationName: 'tema-bot',
    maxConnections: 5,
    onPoolError: (err) => logger.error({ err }, 'postgres: ошибка простаивающего соединения'),
  });
  // Только постановка задач: обслуживание и расписания — у worker.
  const boss = new PgBoss({
    connectionString: config.databaseUrl,
    schema: PGBOSS_SCHEMA,
    application_name: 'tema-bot',
    supervise: false,
    schedule: false,
  });
  boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));
  const valkey = new Redis(config.valkeyUrl, {
    connectionName: 'tema-bot',
    connectTimeout: 5_000,
    commandTimeout: 1_000,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 2_000),
  });
  // Без слушателя iovalkey печатает ошибки в консоль мимо pino; пароль из URL в текст не попадает.
  valkey.on('error', (err: Error) => logger.warn({ err }, 'valkey: ошибка соединения'));

  const close = async () => {
    await boss.stop({ graceful: true }).catch(() => {});
    await db.destroy().catch(() => {});
    valkey.disconnect();
  };
  try {
    await boss.start();
    // Очереди создаёт и настраивает worker; создаём и здесь (идемпотентно, политика — standard),
    // чтобы первый /start после первого релиза не зависел от того, кто стартовал раньше.
    await boss.createQueue(JOB_QUEUES.outboxDispatch);
    await boss.createQueue(JOB_QUEUES.botFaq);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    actions: createBotActions({ db, boss, valkey, logger, now: () => new Date() }),
    close,
  };
}
