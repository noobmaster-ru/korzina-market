import type { ErrorCode, ErrorResponse } from '@tema/contracts';

// HTTP-клиент admin API (§11, @tema/contracts admin/*). Контракты подключаем только типами:
// рантайм @tema/contracts тянет zod и все схемы в бандл, а проверяет ответы сервер. Пути и роли
// сверяет с контрактами test/resources.test.ts.
//
// Сессия — httpOnly-cookie `tema_admin` на том же origin admin.<domain> (Path=/api/admin):
// скрипт её не видит, fetch отправляет сам (`credentials: 'same-origin'`).

/** Префикс admin API: все пути `/api/admin/v1/*` (@tema/contracts `adminRoutes`). */
export const ADMIN_API_BASE = '/api/admin/v1';

/** Ошибки полей формы: `имя.в.snake_case` → текст для модератора (`errorResponseSchema.fields`). */
export type FieldErrors = Readonly<Record<string, string>>;

/**
 * Ошибка admin API. Совместима с `HttpError` Refine: `statusCode`, `message` (текст для
 * уведомления) и `errors` — ошибки полей, которые useForm Refine раскладывает по полям формы.
 */
export class AdminApiError extends Error {
  readonly statusCode: number;
  /** Код из `{ error: { code } }`; `undefined` — ответ не в формате API (прокси, сеть). */
  readonly code: ErrorCode | undefined;
  readonly errors: FieldErrors | undefined;
  /** `message` сервера — для логов и отладки, пользователю не показывается (@tema/contracts). */
  readonly serverMessage: string | undefined;

  constructor(options: {
    statusCode: number;
    code: ErrorCode | undefined;
    errors?: FieldErrors | undefined;
    serverMessage?: string | undefined;
  }) {
    super(errorText(options.statusCode, options.code, options.errors));
    this.name = 'AdminApiError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.errors = options.errors;
    this.serverMessage = options.serverMessage;
  }
}

/** statusCode 0 — сеть: запрос не дошёл или ответ не получен. */
export const NETWORK_ERROR_STATUS = 0;

const CODE_TEXT: Partial<Record<ErrorCode, string>> = {
  bad_request: 'Проверьте заполнение полей',
  unauthorized: 'Сессия истекла — войдите снова',
  invalid_credentials: 'Неверный email, пароль или код из приложения',
  forbidden: 'Недостаточно прав для этого действия',
  not_found: 'Запись не найдена — возможно, её уже удалили',
  conflict: 'Действие невозможно: запись используется или изменена параллельно',
  rate_limited: 'Слишком много запросов — повторите через минуту',
  internal: 'Ошибка сервера — повторите позже',
};

/** Текст уведомления: по коду ошибки, плюс тексты полей от сервера (они для модератора). */
export function errorText(
  statusCode: number,
  code: ErrorCode | undefined,
  fields?: FieldErrors,
): string {
  const base =
    (code && CODE_TEXT[code]) ??
    (statusCode === NETWORK_ERROR_STATUS
      ? 'Нет связи с сервером'
      : statusCode >= 500
        ? 'Ошибка сервера — повторите позже'
        : `Ошибка запроса (HTTP ${statusCode})`);
  const details = fields ? Object.values(fields).filter(Boolean) : [];
  return details.length > 0 ? `${base}: ${details.join('; ')}` : base;
}

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Параметры строки запроса; `undefined`, `null` и `''` пропускаются. */
  query?: Readonly<Record<string, QueryValue>>;
  /** Тело запроса — JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

export interface AdminHttp {
  /**
   * Запрос к admin API. `path` — относительный (`categories/1`) от `ADMIN_API_BASE` или
   * абсолютный (`/api/admin/v1/…`). Не-2xx → `AdminApiError`.
   */
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

/** Полный путь с query. Абсолютные пути вне `/api/admin/` не принимаем: клиент только для админки. */
export function buildUrl(path: string, query?: Readonly<Record<string, QueryValue>>): string {
  const url = path.startsWith('/') ? path : `${ADMIN_API_BASE}/${path}`;
  if (!url.startsWith('/api/admin/')) {
    throw new Error(`admin API: путь вне /api/admin/: ${path}`);
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

async function readError(response: Response): Promise<AdminApiError> {
  let body: Partial<ErrorResponse> | undefined;
  try {
    body = (await response.json()) as Partial<ErrorResponse>;
  } catch {
    body = undefined;
  }
  const error = body?.error;
  return new AdminApiError({
    statusCode: response.status,
    code: error?.code,
    errors: error?.fields,
    serverMessage: error?.message,
  });
}

export function createAdminHttp(options: { fetch?: typeof fetch } = {}): AdminHttp {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  return {
    async request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
      const { method = 'GET', query, body, signal } = requestOptions;
      const headers: Record<string, string> = { Accept: 'application/json' };
      const init: RequestInit = { method, headers, credentials: 'same-origin', cache: 'no-store' };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      if (signal) {
        init.signal = signal;
      }

      let response: Response;
      try {
        response = await doFetch(buildUrl(path, query), init);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') {
          throw cause;
        }
        throw new AdminApiError({
          statusCode: NETWORK_ERROR_STATUS,
          code: undefined,
          serverMessage: cause instanceof Error ? cause.message : String(cause),
        });
      }
      if (!response.ok) {
        throw await readError(response);
      }
      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    },
  };
}

/** Общий клиент приложения. Тесты создают свой с подменённым fetch. */
export const adminHttp: AdminHttp = createAdminHttp();
