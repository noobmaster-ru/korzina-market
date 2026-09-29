import { createApiRootPool, createBotApiTransport } from '@tema/telegram';
import { Api } from 'grammy';
import type { ApiTelegramConfig } from '../config.ts';
import type { Logger } from '../logger.ts';

// Bot API в API (PLAN §8.4 п. 1, §13.2; этап 5.4): только счёт Stars для шторки оплаты
// (`createInvoiceLink`) — через тот же ретранслятор, что бот и worker. Без повторов auto-retry:
// человек ждёт шторку, сбой — ошибка, шторка предложит повторить.

/** Таймаут запроса к Bot API, с: дольше шторка не ждёт. */
export const API_BOT_TIMEOUT_S = 10;

export function createApiTelegram(
  botToken: string,
  config: ApiTelegramConfig,
  logger: Logger,
): Api {
  const log = logger.child({ component: 'telegram' });
  const pool = createApiRootPool({
    roots: config.apiRoots,
    token: botToken,
    relaySecret: config.relaySecret,
    onEvent: (event) => {
      if (event.type === 'root_up') log.info(event, 'api-roots: корень снова доступен');
      else log.warn(event, 'api-roots: корень Bot API недоступен или переключён');
    },
  });
  const transport = createBotApiTransport({
    token: botToken,
    pool,
    relaySecret: config.relaySecret,
    timeoutSeconds: API_BOT_TIMEOUT_S,
  });
  return new Api(botToken, transport.clientOptions);
}
