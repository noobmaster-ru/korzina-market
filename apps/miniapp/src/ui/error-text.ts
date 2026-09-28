import { ApiError } from '../api/client.ts';
import { STATE_TEXTS } from '../texts.ts';

/**
 * Текст ошибки загрузки на экране. 401 сюда доходит, только если молчаливый повтор bootstrap
 * тоже не прошёл (§6.1 п. 3): initData устарел — помогает только перезапуск. Остальное — сеть,
 * сервер или лимит (§6.4).
 */
export function errorText(error: unknown): string {
  return error instanceof ApiError && error.status === 401
    ? STATE_TEXTS.sessionError
    : STATE_TEXTS.loadError;
}
