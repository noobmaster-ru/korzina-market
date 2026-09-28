import { ApiError } from '../api/client.ts';
import { STATE_TEXTS } from '../texts.ts';

/**
 * Текст ошибки загрузки на экране. 401 сюда доходит, только если молчаливый повтор bootstrap
 * тоже не прошёл (§6.1 п. 3): initData устарел — помогает только перезапуск. 404 — того, что
 * открыто по ссылке, уже нет (`notFound` экрана; нет — как сбой). Остальное — сеть, сервер или
 * лимит (§6.4).
 */
export function errorText(error: unknown, notFound?: string): string {
  if (error instanceof ApiError && error.status === 401) return STATE_TEXTS.sessionError;
  if (error instanceof ApiError && error.status === 404 && notFound !== undefined) return notFound;
  return STATE_TEXTS.loadError;
}
