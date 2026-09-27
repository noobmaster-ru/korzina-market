// Загрузка XML источников курса (PLAN §8.5). Ответ читается байтами и декодируется по charset:
// ЦБ РФ отдаёт windows-1251 (`Content-Type: application/xml; charset=windows-1251` и такой же
// encoding в XML-декларации), Нацбанк РК — UTF-8. `Response.text()` не годится: он всегда
// декодирует как UTF-8.

/** Функция загрузки — глобальный `fetch` или подмена в тестах. */
export type FetchFn = typeof fetch;

/** Ответ ЦБ ~10 КБ, Нацбанка ~14 КБ: больше мегабайта — не тот документ. */
const MAX_RESPONSE_BYTES = 1024 * 1024;

/** Таймаут одного запроса. Задача ограничена `expireInSeconds` (jobs/fx-fetch.ts). */
export const FX_REQUEST_TIMEOUT_MS = 15_000;

export class FxSourceError extends Error {
  override readonly name = 'FxSourceError';
}

export interface FetchXmlOptions {
  fetch: FetchFn;
  /** Отмена задачи pg-boss (`job.signal`); таймаут запроса добавляется сверху. */
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** GET и декодирование XML. Ошибка сети, статус не 2xx, пустой или слишком большой ответ — throw. */
export async function fetchXml(url: string, options: FetchXmlOptions): Promise<string> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? FX_REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await options.fetch(url, {
    signal,
    headers: { accept: 'application/xml, text/xml;q=0.9, */*;q=0.1' },
    redirect: 'follow',
  });
  if (!response.ok) {
    // Тело не нужно, но его надо освободить, иначе соединение висит до GC.
    await response.body?.cancel().catch(() => {});
    throw new FxSourceError(`HTTP ${response.status} от ${new URL(url).host}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new FxSourceError(`пустой ответ от ${new URL(url).host}`);
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    throw new FxSourceError(`ответ ${new URL(url).host} больше ${MAX_RESPONSE_BYTES} байт`);
  }
  return decodeXml(bytes, response.headers.get('content-type'));
}

/**
 * Декодирует XML: charset из Content-Type, иначе encoding из XML-декларации, иначе UTF-8
 * (умолчание XML 1.0). Неизвестная TextDecoder кодировка — ошибка, а не молчаливый UTF-8.
 */
export function decodeXml(bytes: Uint8Array, contentType: string | null): string {
  const label = charsetFromContentType(contentType) ?? encodingFromDeclaration(bytes) ?? 'utf-8';
  let decoder: InstanceType<typeof TextDecoder>;
  try {
    decoder = new TextDecoder(label);
  } catch {
    throw new FxSourceError(`неизвестная кодировка ответа: ${label}`);
  }
  return decoder.decode(bytes);
}

function charsetFromContentType(contentType: string | null): string | undefined {
  const match = contentType ? /;\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType) : null;
  return match?.[1]?.toLowerCase();
}

function encodingFromDeclaration(bytes: Uint8Array): string | undefined {
  // Декларация — ASCII в начале документа; latin1 не ломается ни на каких байтах.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  return /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]?.toLowerCase();
}
