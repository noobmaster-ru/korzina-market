import {
  type ApiRootPoolEvent,
  type BotApiTransport,
  createApiRootPool,
  createBotApiTransport,
} from '@tema/telegram';
import { createRetryTransformer } from '@tema/telegram/bot-api';
import { Api } from 'grammy';
import type { TelegramConfig } from './config.ts';
import type { Logger } from './logger.ts';

// Bot API для задач worker (§4 принцип 2, §13.2): один пул корней и один транспорт на процесс —
// фото профиля, профиль бота, дальше outbox и закрытый канал. Пул без фоновых проверок: запросы
// worker редкие по сравнению с long polling бота; сетевая ошибка сама запускает проверку корней
// (`triggerCheck` в транспорте), повтор задачи pg-boss уходит через живой корень.

/** Таймаут запроса к Bot API, с: grammY по умолчанию ждёт 500 с. */
export const WORKER_API_TIMEOUT_S = 20;

export interface WorkerTelegram {
  readonly api: Api;
  readonly transport: BotApiTransport;
}

export function createWorkerTelegram(config: TelegramConfig, logger: Logger): WorkerTelegram {
  const log = logger.child({ component: 'telegram' });
  const pool = createApiRootPool({
    roots: config.apiRoots,
    token: config.botToken,
    relaySecret: config.relaySecret,
    onEvent: (event) => logPoolEvent(log, event),
  });
  const transport = createBotApiTransport({
    token: config.botToken,
    pool,
    relaySecret: config.relaySecret,
    timeoutSeconds: WORKER_API_TIMEOUT_S,
  });
  const api = new Api(config.botToken, transport.clientOptions);
  // 429 и 5xx — повторы auto-retry (§7.3); сетевые ошибки не повторяем: задачу повторит pg-boss.
  api.config.use(createRetryTransformer());
  return { api, transport };
}

function logPoolEvent(logger: Logger, event: ApiRootPoolEvent): void {
  if (event.type === 'root_up') logger.info(event, 'api-roots: корень снова доступен');
  else if (event.type === 'all_down')
    logger.error(event, 'api-roots: недоступны все корни Bot API');
  else logger.warn(event, 'api-roots: корень Bot API недоступен или переключён');
}
