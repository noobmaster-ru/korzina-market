import type { BootstrapResponse, ErrorCode, ErrorResponse } from '@tema/contracts';

// Контракты подключаем только типами: рантайм @tema/contracts тянет zod в стартовый бандл
// (бюджет 140 КБ gz, §5.3). Путь и формат заголовков сверяет test/api-client.test.ts.
export const BOOTSTRAP_PATH = '/api/v1/bootstrap';

/** Ошибка API в едином формате `{ error: { code, message } }` (@tema/contracts). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;

  constructor(status: number, code: ErrorCode | undefined, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ApiClientOptions {
  /** Текущий сырой initData (§6.1 п. 1). Нет — bootstrap невозможен. */
  getInitData: () => string | undefined;
  /** Каждый успешный bootstrap, включая молчаливый повтор на 401: свежие данные для UI. */
  onBootstrap?: (data: BootstrapResponse) => void;
  fetch?: typeof fetch;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export interface ApiClient {
  /** `GET /api/v1/bootstrap` с `Authorization: tma …`; параллельные вызовы склеиваются. */
  bootstrap(): Promise<BootstrapResponse>;
  /** Запрос с `Authorization: Bearer …`; на 401 — один молчаливый bootstrap и повтор (§6.1 п. 3). */
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: Partial<ErrorResponse> | undefined;
  try {
    body = (await response.json()) as Partial<ErrorResponse>;
  } catch {
    body = undefined;
  }
  return new ApiError(
    response.status,
    body?.error?.code,
    body?.error?.message ?? `HTTP ${response.status}`,
  );
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  let token: string | undefined;
  let inflight: Promise<BootstrapResponse> | undefined;

  async function runBootstrap(): Promise<BootstrapResponse> {
    const initData = options.getInitData();
    if (!initData) {
      throw new ApiError(
        401,
        'unauthorized',
        'initData недоступен: приложение открыто не в Telegram',
      );
    }
    const response = await doFetch(BOOTSTRAP_PATH, {
      headers: { Authorization: `tma ${initData}` },
    });
    if (!response.ok) {
      throw await toApiError(response);
    }
    const data = (await response.json()) as BootstrapResponse;
    token = data.session.token;
    options.onBootstrap?.(data);
    return data;
  }

  function bootstrap(): Promise<BootstrapResponse> {
    inflight ??= runBootstrap().finally(() => {
      inflight = undefined;
    });
    return inflight;
  }

  async function session(): Promise<string> {
    return token ?? (await bootstrap()).session.token;
  }

  function send(path: string, sessionToken: string, request: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${sessionToken}` };
    const init: RequestInit = { method: request.method ?? 'GET', headers };
    if (request.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(request.body);
    }
    if (request.signal) {
      init.signal = request.signal;
    }
    return doFetch(path, init);
  }

  async function request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
    const used = await session();
    let response = await send(path, used, requestOptions);
    if (response.status === 401) {
      // Сессия истекла или Valkey её потерял. Если соседний запрос уже обновил токен —
      // повторяем с ним, иначе один bootstrap на всех. Второй 401 — отдаём ошибку.
      const fresh =
        token !== undefined && token !== used ? token : (await bootstrap()).session.token;
      response = await send(path, fresh, requestOptions);
    }
    if (!response.ok) {
      throw await toApiError(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  return { bootstrap, request };
}
