import type { FastifyReply, FastifyRequest } from 'fastify';

// HTTP-заголовки кэша ответов Mini App (§5.3, §6.2, §6.4).
//
// - Общие ответы каталога (плитки, категории, товары, поиск, FAQ): `private, no-cache` + ETag по
//   версии каталога. Service Worker в iOS WKWebView нет (§5.3), поэтому опора — HTTP-кэш
//   webview и persist Query: клиент каждый раз переспрашивает сервер, а при той же версии
//   получает 304 без тела. `private` — ответ получен по Bearer-токену, общим прокси его не
//   хранить. Максимальный возраст не задаём: правка в админке видна сразу.
// - Пользовательские ответы (избранное, настройки): `private, no-store`.
// - Ответы с `requiresAccess`: `private, no-store` ставит хук доступа (src/access.ts, §6.2
//   правило paywall 3) — и на 402, и на 200.

export const PUBLIC_CACHE_CONTROL = 'private, no-cache';
export const USER_CACHE_CONTROL = 'private, no-store';

/** Слабое сравнение ETag из `If-None-Match` (RFC 9110 §13.1.2): список через запятую или `*`. */
export function etagMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined || header === '') return false;
  const weak = (value: string) => value.trim().replace(/^W\//, '');
  const target = weak(etag);
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || weak(value) === target;
  });
}

/**
 * Ставит заголовки общего ответа и проверяет условный запрос. `true` — клиенту хватит 304:
 * обработчик отвечает `notModified(reply)` и не читает ни кэш, ни БД.
 */
export function publicResponse(
  request: FastifyRequest,
  reply: FastifyReply,
  etag: string,
): boolean {
  reply.header('cache-control', PUBLIC_CACHE_CONTROL);
  reply.header('etag', etag);
  return etagMatches(request.headers['if-none-match'], etag);
}

/**
 * 304 Not Modified без тела. В контрактах 304 нет (у него нет тела и схемы), поэтому здесь
 * нетипизированный `FastifyReply`: у типизированного провайдер разрешает только коды из схемы.
 */
export function notModified(reply: FastifyReply): FastifyReply {
  return reply.code(304).send();
}
