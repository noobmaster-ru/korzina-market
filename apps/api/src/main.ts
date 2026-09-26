import { createDb } from '@tema/db';
import { createTelegramAuth } from '@tema/telegram';
import { type App, buildApp } from './app.ts';
import { type ApiConfig, loadConfig } from './config.ts';
import { createLogger } from './logger.ts';
import { closeValkey, createValkey } from './valkey.ts';

let config: ApiConfig;
try {
  config = loadConfig();
} catch (err) {
  // Логгера ещё нет: его уровень берётся из того же окружения.
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel });

const db = createDb({
  connectionString: config.databaseUrl,
  applicationName: 'tema-api',
  onPoolError: (err) => logger.error({ err }, 'postgres: ошибка простаивающего соединения'),
});
const valkey = createValkey(config.valkeyUrl, { logger });
const platformAuth = createTelegramAuth({
  botToken: config.botToken,
  maxAgeSeconds: config.initDataMaxAgeSeconds,
});

async function closeDeps(): Promise<void> {
  await Promise.allSettled([closeValkey(valkey), db.destroy()]);
}

let app: App;
try {
  app = await buildApp({
    db,
    valkey,
    platformAuth,
    logger,
    sessionTtlSeconds: config.sessionTtlSeconds,
    trustProxy: config.trustProxy,
  });
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  logger.fatal({ err }, 'api: не удалось запуститься');
  await closeDeps();
  process.exit(1);
}

let stopping = false;

// Деплой перезапускает процессы API по одному (§13.3): Fastify дожидается запросов в работе,
// новым отвечает 503, Caddy тем временем шлёт их во второй процесс.
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    logger.warn({ signal }, 'api: повторный сигнал, выход без ожидания');
    process.exit(1);
  }
  stopping = true;
  logger.info({ signal }, 'api: остановка');
  try {
    await app.close();
    await closeDeps();
    logger.info('api: остановлен');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'api: ошибка при остановке');
    process.exit(1);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
