import { autoRetry } from '@grammyjs/auto-retry';
import type { Transformer } from 'grammy';

// Повторы запросов к Bot API — общие для apps/bot и apps/worker (§3, §7.3).

/**
 * auto-retry для всех методов, кроме `getUpdates` (§3, §7.3).
 *
 * - 429: ждём `retry_after`, но не дольше 60 с. Дольше ответ пользователю уже не нужен: бот
 *   держал бы очередь `sequentialize` своего чата, а задачу outbox повторит pg-boss.
 * - 5xx от Telegram: до 3 повторов с backoff.
 * - Сетевые ошибки (HttpError) не повторяем: запрос мог дойти до Telegram, и повтор дал бы
 *   дубль сообщения. Корень при этом переключает пул (`triggerCheck` в транспорте),
 *   гарантированную доставку делает outbox (`outbox.dispatch`, повторы pg-boss).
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
