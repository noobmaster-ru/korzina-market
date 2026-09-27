import type { OpenNotificationParams } from '@refinedev/core';
import { AdminApiError } from './http.ts';

// Уведомление о неудачном удалении (DeleteButton → useDelete). Текст сервера модератору не
// показываем (@tema/contracts: `message` — для логов), а общий текст 409 «запись используется
// или изменена параллельно» не говорит, что делать. Поэтому у ресурсов, которые API может не
// удалить (409), — своя причина и что сделать; тексты полей сервера, если есть, — к ней.

export function deleteErrorNotification(
  message: string,
  conflictHint: string,
): (error?: unknown) => OpenNotificationParams {
  return (error) => {
    if (error instanceof AdminApiError && error.statusCode === 409) {
      const details = error.errors ? Object.values(error.errors).filter(Boolean) : [];
      return {
        type: 'error',
        message,
        description: details.length > 0 ? `${conflictHint} (${details.join('; ')})` : conflictHint,
      };
    }
    return {
      type: 'error',
      message,
      description: error instanceof Error ? error.message : '',
    };
  };
}
