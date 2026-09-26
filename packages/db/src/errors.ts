// Причина ошибки БД для логов и stderr: одной строкой и без секретов строки подключения.

/** `postgres://user:пароль@host` → `postgres://user:***@host` (любая схема URL). */
const URL_PASSWORD = /\b([a-z][a-z\d+.-]*:\/\/[^\s/:@]*:)[^\s/@]*@/gi;
/** `password=…` из keyword-формата libpq, в том числе в кавычках. */
const KEYWORD_PASSWORD = /\bpassword\s*=\s*(?:'(?:[^'\\]|\\.)*'|\S+)/gi;

/** Глубина вложенности `cause`/`errors`: цепочки pg и kysely короче, это защита от циклов. */
const MAX_DEPTH = 5;

/** Скрывает пароли строк подключения в тексте: и URL, и keyword-формат (`password=…`). */
export function redactConnectionSecrets(text: string): string {
  return text.replace(URL_PASSWORD, '$1***@').replace(KEYWORD_PASSWORD, 'password=***');
}

/**
 * Настоящая причина ошибки одной строкой: сообщение и код, вложенные ошибки `AggregateError`
 * и цепочка `cause`. Пароли строк подключения скрыты ({@link redactConnectionSecrets}).
 *
 * Зачем: для `localhost` pg пробует ::1 и 127.0.0.1 и бросает `AggregateError` с ПУСТЫМ
 * message, а причины (`connect ECONNREFUSED 127.0.0.1:5432`) лежат в `errors`. Сериализатор
 * pino печатает только message с цепочкой cause, поэтому без этой строки в логе не видно,
 * почему не удалось подключиться.
 *
 * Пример: `AggregateError (ECONNREFUSED): connect ECONNREFUSED ::1:5432; connect ECONNREFUSED 127.0.0.1:5432`.
 */
export function describeDbError(error: unknown): string {
  return redactConnectionSecrets(describe(error, 0, new Set()));
}

function describe(error: unknown, depth: number, seen: Set<unknown>): string {
  if (!(error instanceof Error)) {
    return typeof error === 'string' ? error : String(error);
  }
  if (seen.has(error) || depth > MAX_DEPTH) {
    return '…';
  }
  seen.add(error);

  let text = error.message || error.name;
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && code !== '' && !text.includes(code)) {
    text = `${text} (${code})`;
  }
  const nested = (error as { errors?: unknown }).errors;
  if (Array.isArray(nested) && nested.length > 0) {
    text = `${text}: ${nested.map((item) => describe(item, depth + 1, seen)).join('; ')}`;
  }
  if (error.cause !== undefined) {
    text = `${text}; причина: ${describe(error.cause, depth + 1, seen)}`;
  }
  return text;
}
