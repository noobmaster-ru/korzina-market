import { Redis } from 'iovalkey';
import type { Logger } from './logger.ts';

// Valkey для worker: общий лимитер отправки в Bot API (§7.3, @tema/telegram send-limiter.ts).
// Как у apps/api: команды ограничены по времени, при обрыве — переподключение без конца.

export type Valkey = Redis;

export interface CreateValkeyOptions {
  readonly logger: Logger;
  /** Префикс ключей: в проде не нужен (своя БД Valkey), в тестах изолирует прогон. */
  readonly keyPrefix?: string;
}

export function createValkey(url: string, options: CreateValkeyOptions): Valkey {
  const client = new Redis(url, {
    connectionName: 'tema-worker',
    keyPrefix: options.keyPrefix,
    connectTimeout: 5_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 2_000),
  });
  // Без слушателя iovalkey печатает ошибки в консоль мимо pino. Пароль из URL в текст не попадает.
  client.on('error', (err: Error) => {
    options.logger.warn({ err }, 'valkey: ошибка соединения');
  });
  return client;
}

/** QUIT с ожиданием ответов; если Valkey недоступен — просто рвём соединение. */
export async function closeValkey(client: Valkey): Promise<void> {
  if (client.status === 'end') return;
  try {
    await Promise.race([
      client.quit(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2_000).unref()),
    ]);
  } catch {
    client.disconnect();
  }
}
