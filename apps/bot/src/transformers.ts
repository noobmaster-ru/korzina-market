import { autoRetry } from '@grammyjs/auto-retry';
import type { Transformer } from 'grammy';
import type { Update } from 'grammy/types';
import type { Logger } from './logger.ts';

/**
 * auto-retry для всех методов, кроме `getUpdates` (§3, §7.3).
 *
 * - 429: ждём `retry_after`, но не дольше 60 с. Дольше ответ пользователю уже не нужен,
 *   а обработчик держит очередь `sequentialize` своего чата.
 * - 5xx от Telegram: до 3 повторов с backoff.
 * - Сетевые ошибки (HttpError) не повторяем: запрос мог дойти до Telegram, и повтор дал бы
 *   дубль сообщения. Корень при этом переключает пул (`triggerCheck` в транспорте),
 *   гарантированную доставку делает outbox на этапе 4.6.
 * - `getUpdates` повторяет сам runner. Иначе backoff auto-retry (до часа между попытками)
 *   задержал бы возврат бота после восстановления ретранслятора.
 */
export function createRetryTransformer(): Transformer {
  const retry = autoRetry({
    maxDelaySeconds: 60,
    maxRetryAttempts: 3,
    rethrowHttpErrors: true,
  });
  return (prev, method, payload, signal) =>
    method === 'getUpdates' ? prev(method, payload, signal) : retry(prev, method, payload, signal);
}

export interface PollingMonitor {
  readonly transformer: Transformer;
  /** `update_id` последнего полученного апдейта: им подтверждаем offset при остановке. */
  lastUpdateId(): number | null;
}

/**
 * Наблюдение за long polling. Runner запущен с `silent: true`, иначе он пишет ошибки
 * `getUpdates` через console.error мимо pino и мимо вычистки токена.
 *
 * При недоступном ретрансляторе runner повторяет запрос каждые несколько секунд. Чтобы не
 * засыпать Loki, пишем warn только на первую ошибку серии и info на восстановление.
 * Сам факт недоступности корней видно по событиям пула (§13.4, алерт «недоступен ретранслятор»).
 */
export function createPollingMonitor(logger: Logger): PollingMonitor {
  let lastUpdateId: number | null = null;
  let failures = 0;
  let failingSince = 0;

  const onFailure = (details: Record<string, unknown>): void => {
    failures += 1;
    if (failures === 1) {
      failingSince = Date.now();
      logger.warn(details, 'getUpdates: ошибка, runner повторит запрос');
    } else {
      logger.debug({ ...details, failures }, 'getUpdates: ошибка повторяется');
    }
  };

  const onSuccess = (): void => {
    if (failures > 0) {
      logger.info({ failures, downMs: Date.now() - failingSince }, 'getUpdates: восстановлен');
      failures = 0;
    }
  };

  const transformer: Transformer = async (prev, method, payload, signal) => {
    if (method !== 'getUpdates') {
      return prev(method, payload, signal);
    }
    try {
      const response = await prev(method, payload, signal);
      if (response.ok) {
        onSuccess();
        const last = (response.result as Update[]).at(-1)?.update_id;
        if (last !== undefined && (lastUpdateId === null || last > lastUpdateId)) {
          lastUpdateId = last;
        }
      } else {
        onFailure({ error_code: response.error_code, description: response.description });
      }
      return response;
    } catch (error) {
      // Прерывание при остановке — не ошибка.
      if (signal?.aborted !== true) {
        onFailure({ err: error });
      }
      throw error;
    }
  };

  return { transformer, lastUpdateId: () => lastUpdateId };
}
