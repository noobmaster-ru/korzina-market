import { PgBoss } from 'pg-boss';
import { startHealthFile } from './health-file.ts';
import { registerJobs } from './jobs.ts';
import type { Logger } from './logger.ts';

/** Отдельная схема pg-boss: не смешивается с таблицами приложения в `public`. */
export const PGBOSS_SCHEMA = 'pgboss';

/**
 * Сколько ждать завершения активных задач при остановке. Должно быть меньше
 * `stop_grace_period` контейнера (у Docker по умолчанию 10 с), иначе процесс убьёт SIGKILL.
 * Незавершённые задачи pg-boss помечает failed, и они уходят на повтор.
 */
export const SHUTDOWN_TIMEOUT_MS = 8_000;

export interface StartWorkerOptions {
  databaseUrl: string;
  logger: Logger;
  /** Для тестов: одноразовая схема вместо `pgboss`. */
  schema?: string;
  /** Файл-пульс Docker HEALTHCHECK (HEALTH_FILE); `undefined` — не писать. */
  healthFile?: string | undefined;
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
  databaseUrl,
  logger,
  schema = PGBOSS_SCHEMA,
  healthFile,
  healthFileIntervalMs,
}: StartWorkerOptions): Promise<RunningWorker> {
  const boss = new PgBoss({
    connectionString: databaseUrl,
    schema,
    application_name: 'tema-worker',
  });

  // Без обработчика 'error' EventEmitter бросит исключение и уронит процесс.
  boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));
  boss.on('warning', (warning) =>
    logger.warn({ data: warning.data }, `pg-boss: ${warning.message}`),
  );

  try {
    await boss.start();
    await registerJobs(boss, { logger });
  } catch (err) {
    // Закрываем пул, иначе открытые соединения удержат процесс.
    await boss.stop({ graceful: false }).catch(() => {});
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
    path: healthFile,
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
      await boss.stop({ graceful: true, timeout: SHUTDOWN_TIMEOUT_MS });
    },
  };
}
