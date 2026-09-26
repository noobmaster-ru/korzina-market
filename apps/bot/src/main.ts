import { type RunningBot, StartupError, startBot } from './app.ts';
import { type BotConfig, loadConfig } from './config.ts';
import { createLogger } from './logger.ts';

let config: BotConfig;
try {
  config = loadConfig();
} catch (error) {
  // Логгера ещё нет: уровень и токен берутся из того же окружения. Текст без значений секретов.
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel, botToken: config.botToken });

// Штатный вывод Node печатает ошибку как есть, мимо вычистки токена в логгере.
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'bot: необработанное исключение');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'bot: необработанный rejected-промис');
  process.exit(1);
});

let running: RunningBot;
try {
  running = await startBot({ config, logger });
} catch (error) {
  if (error instanceof StartupError) {
    logger.fatal(error.message);
  } else {
    logger.fatal({ err: error }, 'bot: не удалось запустить');
  }
  process.exit(1);
}

let stopping = false;

running.done.catch(async (error: unknown) => {
  if (stopping) {
    return;
  }
  // 401 — токен отозван, 409 — запущен второй экземпляр. Повторять бессмысленно.
  logger.fatal({ err: error }, 'bot: long polling остановлен с ошибкой');
  await running.stop().catch(() => {});
  process.exit(1);
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    logger.warn({ signal }, 'bot: повторный сигнал, выход без ожидания');
    process.exit(1);
  }
  stopping = true;
  logger.info({ signal }, 'bot: остановка');
  try {
    await running.stop();
    logger.info('bot: остановлен');
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'bot: ошибка при остановке');
    process.exit(1);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
