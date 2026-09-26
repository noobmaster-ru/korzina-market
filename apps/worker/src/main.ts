import { loadConfig, type WorkerConfig } from './config.ts';
import { createLogger } from './logger.ts';
import { PGBOSS_SCHEMA, type RunningWorker, startWorker } from './worker.ts';

let config: WorkerConfig;
try {
  config = loadConfig();
} catch (err) {
  // Логгера ещё нет: уровень берётся из того же окружения.
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger(config.logLevel);

let worker: RunningWorker;
try {
  worker = await startWorker({
    databaseUrl: config.databaseUrl,
    logger,
    healthFile: config.healthFile,
  });
} catch (err) {
  logger.fatal({ err }, 'worker: не удалось запустить pg-boss');
  process.exit(1);
}

let stopping = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    logger.warn({ signal }, 'worker: повторный сигнал, выход без ожидания задач');
    process.exit(1);
  }
  stopping = true;
  logger.info({ signal }, 'worker: остановка');
  try {
    await worker.stop();
    logger.info('worker: остановлен');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'worker: ошибка при остановке');
    process.exit(1);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

logger.info({ schema: PGBOSS_SCHEMA }, 'worker: готов');
