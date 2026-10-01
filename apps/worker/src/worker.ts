import { createDb } from '@tema/db';
import { PgBoss } from 'pg-boss';
import type { WorkerConfig } from './config.ts';
import { startHealthFile } from './health-file.ts';
import { registerJobs } from './jobs.ts';
import type { Logger } from './logger.ts';
import { createWorkerTelegram } from './telegram.ts';
import { closeValkey, createValkey, type Valkey } from './valkey.ts';

/** Отдельная схема pg-boss: не смешивается с таблицами приложения в `public`. */
export const PGBOSS_SCHEMA = 'pgboss';

/**
 * Сколько ждать завершения активных задач при остановке. Должно быть меньше
 * `stop_grace_period` контейнера (у Docker по умолчанию 10 с), иначе процесс убьёт SIGKILL.
 * Незавершённые задачи pg-boss помечает failed, и они уходят на повтор.
 */
export const SHUTDOWN_TIMEOUT_MS = 8_000;

export interface StartWorkerOptions {
  /** Окружение worker: DATABASE_URL, HEALTH_FILE (файл-пульс Docker HEALTHCHECK) и настройки задач. */
  config: WorkerConfig;
  logger: Logger;
  /** Для тестов: одноразовая схема вместо `pgboss`. */
  schema?: string;
  /** Для тестов: период обновления файла-пульса, мс. */
  healthFileIntervalMs?: number;
}

export interface RunningWorker {
  boss: PgBoss;
  /** pg-boss запущен и не остановлен: по этому признаку обновляется файл-пульс. */
  isHealthy(): boolean;
  /** Graceful stop: перестаёт брать задачи, ждёт активные, закрывает пул. */
  stop(): Promise<void>;
}

export async function startWorker({
  config,
  logger,
  schema = PGBOSS_SCHEMA,
  healthFileIntervalMs,
}: StartWorkerOptions): Promise<RunningWorker> {
  const boss = new PgBoss({
    connectionString: config.databaseUrl,
    schema,
    application_name: 'tema-worker',
    // Очереди с `notify` (outbox.dispatch) будят worker сразу после постановки задачи: ответ
    // бота не ждёт опроса. Держит одно отдельное соединение; без него pg-boss опрашивает.
    useListenNotify: true,
  });
  // Kysely для обработчиков задач (таблицы приложения). Пул отдельный от pg-boss: у того свой.
  const db = createDb({
    connectionString: config.databaseUrl,
    applicationName: 'tema-worker',
    onPoolError: (err) => logger.error({ err }, 'postgres: ошибка простаивающего соединения'),
  });

  // Без обработчика 'error' EventEmitter бросит исключение и уронит процесс.
  boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));
  boss.on('warning', (warning) =>
    logger.warn({ data: warning.data }, `pg-boss: ${warning.message}`),
  );

  // Лимитер отправки сообщений бота (§7.3) — только с настройками сообщений.
  let valkey: Valkey | undefined;
  try {
    await boss.start();
    const telegram =
      config.telegram === undefined ? undefined : createWorkerTelegram(config.telegram, logger);
    valkey =
      config.messaging?.valkeyUrl || config.marketplaceValkeyUrl
        ? createValkey(config.messaging?.valkeyUrl ?? config.marketplaceValkeyUrl ?? '', { logger })
        : undefined;
    await registerJobs(boss, { logger, db, config, telegram, valkey });
  } catch (err) {
    // Закрываем пулы, иначе открытые соединения удержат процесс.
    await boss.stop({ graceful: false }).catch(() => {});
    await db.destroy().catch(() => {});
    if (valkey !== undefined) await closeValkey(valkey);
    throw err;
  }

  // У pg-boss 12 нет публичного признака «запущен», поэтому состояние ведём сами. 'stopped'
  // ловит и остановку не через наш stop().
  let running = true;
  boss.once('stopped', () => {
    running = false;
  });
  const isHealthy = (): boolean => running;
  const health = startHealthFile({
    path: config.healthFile,
    isHealthy,
    logger,
    ...(healthFileIntervalMs === undefined ? {} : { intervalMs: healthFileIntervalMs }),
  });

  return {
    boss,
    isHealthy,
    stop: async () => {
      running = false;
      await health.stop();
      // Сначала pg-boss дожидается активных задач, потом закрываем их пул БД и Valkey.
      await boss.stop({ graceful: true, timeout: SHUTDOWN_TIMEOUT_MS });
      await db.destroy();
      if (valkey !== undefined) await closeValkey(valkey);
    },
  };
}
