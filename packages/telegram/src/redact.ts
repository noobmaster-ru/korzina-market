/**
 * Токен бота идёт в URI (`/bot<token>/…`, `/file/bot<token>/…`), поэтому любой URL, сообщение
 * об ошибке или стек могут его содержать. Всё, что уходит в логи и события, проходит здесь (§13.2).
 */

// `bot<id>:<secret>` в пути, в том числе с URL-кодированным двоеточием.
const TOKEN_IN_PATH = /bot\d+(?::|%3A)[\w-]+/gi;
// Токен без префикса `bot`: id бота и секрет длиной не меньше 30 символов.
const BARE_TOKEN = /\b\d{5,}(?::|%3A)[\w-]{30,}/gi;

export const REDACTED = '***';

/** `bot<token>` → `bot***`; если передан сам токен, вычищаются и все его вхождения. */
export function redactBotToken(text: string, token?: string): string {
  let out = text.replace(TOKEN_IN_PATH, `bot${REDACTED}`).replace(BARE_TOKEN, REDACTED);
  if (token) {
    for (const form of new Set([token, encodeURIComponent(token)])) {
      out = out.split(form).join(REDACTED);
    }
  }
  return out;
}

const MAX_CAUSE_DEPTH = 4;

/**
 * Копия ошибки без токена в `message`, `stack` и цепочке `cause`. Оригинал не меняем:
 * он может быть общим объектом сторонней библиотеки.
 */
export function sanitizeError(error: unknown, token?: string, depth = 0): Error {
  if (!(error instanceof Error)) {
    return new Error(redactBotToken(String(error), token));
  }
  const cause =
    depth < MAX_CAUSE_DEPTH && error.cause !== undefined
      ? sanitizeError(error.cause, token, depth + 1)
      : undefined;
  const safe = new Error(
    redactBotToken(error.message, token),
    cause === undefined ? undefined : { cause },
  );
  safe.name = error.name;
  safe.stack = error.stack === undefined ? undefined : redactBotToken(error.stack, token);
  // Коды сети (ECONNREFUSED) нужны логам и повторам, status/statusText — сообщению HttpError grammY.
  const { code, status, statusText } = error as {
    code?: unknown;
    status?: unknown;
    statusText?: unknown;
  };
  if (typeof code === 'string') {
    Object.assign(safe, { code });
  }
  if (typeof status === 'number') {
    Object.assign(safe, { status, statusText: typeof statusText === 'string' ? statusText : '' });
  }
  return safe;
}
