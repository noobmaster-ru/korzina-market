import { Redis } from 'iovalkey';
import type { Logger } from './logger.ts';
import { withTimeout } from './timeout.ts';

export type Valkey = Redis;

export interface CreateValkeyOptions {
  readonly logger: Logger;
  /** Префикс всех ключей клиента. В проде не нужен (своя БД Valkey), в тестах изолирует прогон. */
  readonly keyPrefix?: string;
  readonly connectionName?: string;
  /** Верхняя граница на команду, мс. */
  readonly commandTimeoutMs?: number;
}

/**
 * Клиент Valkey 9 (iovalkey). Команды ограничены по времени: при обрыве связи запрос
 * получает 500 через `commandTimeoutMs`, а не висит, а /api/health отвечает 503 (§13.4).
 * Команды до готовности соединения встают в очередь — первые запросы после старта не падают.
 */
export function createValkey(url: string, options: CreateValkeyOptions): Valkey {
  const client = new Redis(url, {
    connectionName: options.connectionName ?? 'tema-api',
    keyPrefix: options.keyPrefix,
    connectTimeout: 5_000,
    commandTimeout: options.commandTimeoutMs ?? 1_000,
    maxRetriesPerRequest: 1,
    // Переподключение бесконечно, с паузой до 2 с.
    retryStrategy: (times) => Math.min(times * 200, 2_000),
  });
  // Без слушателя iovalkey печатает ошибки в консоль мимо pino. URL с паролем в текст не попадает.
  client.on('error', (err: Error) => {
    options.logger.warn({ err }, 'valkey: ошибка соединения');
  });
  return client;
}

/** QUIT с ожиданием ответов; если Valkey недоступен — просто рвём соединение. */
export async function closeValkey(client: Valkey, timeoutMs = 2_000): Promise<void> {
  if (client.status === 'end') return;
  try {
    await withTimeout(client.quit(), timeoutMs, 'valkey quit');
  } catch {
    client.disconnect();
  }
}
