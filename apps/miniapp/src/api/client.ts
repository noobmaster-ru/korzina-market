import type {
  BasketFailure,
  BootstrapResponse,
  ErrorCode,
  ErrorResponse,
  LinkFailure,
} from '@tema/contracts';

// Контракты подключаем только типами: рантайм @tema/contracts тянет zod в стартовый бандл
// (бюджет 140 КБ gz, §5.3). Путь и формат заголовков сверяет test/api-client.test.ts.
export const BOOTSTRAP_PATH = '/api/v1/bootstrap';

/** Ошибка API в едином формате `{ error: { code, message } }` (@tema/contracts). */
export class ApiError extends Error {
  readonly linkCode: LinkFailure | undefined;
  readonly basketCode: BasketFailure | undefined;
  readonly status: number;
  readonly code: ErrorCode | undefined;

  constructor(
    status: number,
    code: ErrorCode | undefined,
    message: string,
    linkCode?: LinkFailure,
    basketCode?: BasketFailure,
  ) {
    super(message);
    this.name = 'ApiError';
    this.linkCode = linkCode;
    this.basketCode = basketCode;
    this.status = status;
    this.code = code;
  }
}

export interface ApiClientOptions {
  /** Текущий сырой initData (§6.1 п. 1). Нет — bootstrap невозможен. */
  getInitData: () => string | undefined;
  /** Каждый успешный bootstrap, включая молчаливый повтор на 401: свежие данные для UI. */
  onBootstrap?: (data: BootstrapResponse) => void;
  /**
   * Bootstrap, который инлайн-скрипт index.html отправил до загрузки JS (§5.3): первый bootstrap
   * берёт его ответ вместо своего запроса, если initData тот же. Сбой сети — обычный запрос.
   */
  earlyBootstrap?: EarlyBootstrap | undefined;
  fetch?: typeof fetch;
}

/** Запрос bootstrap из инлайн-скрипта index.html. */
export interface EarlyBootstrap {
  initData: string;
  response: Promise<Response>;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Запрос переживает уход со страницы (RUM при закрытии Mini App, §5.3). */
  keepalive?: boolean;
}

export interface ApiClient {
  /** `GET /api/v1/bootstrap` с `Authorization: tma …`; параллельные вызовы склеиваются. */
  bootstrap(): Promise<BootstrapResponse>;
  /** Запрос с `Authorization: Bearer …`; на 401 — один молчаливый bootstrap и повтор (§6.1 п. 3). */
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: (Partial<ErrorResponse> & { status?: string; code?: string }) | undefined;
  try {
    body = (await response.json()) as Partial<ErrorResponse>;
  } catch {
    body = undefined;
  }
  const failure = body?.status === 'failed' ? body.code : undefined;
  const linkCodes: readonly string[] = [
    'invalid_url',
    'unsupported_url',
    'source_unavailable',
    'title_not_found',
    'busy',
    'rate_limited',
    'expired',
    'catalog_changed',
  ];
  const basketCodes: readonly string[] = [
    'invalid_url',
    'unsupported_url',
    'source_unavailable',
    'basket_not_found',
    'basket_too_large',
    'invalid_basket',
    'busy',
    'rate_limited',
    'expired',
    'catalog_changed',
  ];
  return new ApiError(
    response.status,
    body?.error?.code,
    body?.error?.message ?? `HTTP ${response.status}`,
    failure && linkCodes.includes(failure) ? (failure as LinkFailure) : undefined,
    failure && basketCodes.includes(failure) ? (failure as BasketFailure) : undefined,
  );
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  let token: string | undefined;
  let inflight: Promise<BootstrapResponse> | undefined;
  let early = options.earlyBootstrap;

  const fetchBootstrap = (initData: string) =>
    doFetch(BOOTSTRAP_PATH, { headers: { Authorization: `tma ${initData}` } });

  async function runBootstrap(): Promise<BootstrapResponse> {
    const initData = options.getInitData();
    if (!initData) {
      throw new ApiError(
        401,
        'unauthorized',
        'initData недоступен: приложение открыто не в Telegram',
      );
    }
    // Ранний ответ — только для первого bootstrap: повтор на 401 должен уйти заново.
    const ready = early?.initData === initData ? early.response : undefined;
    early = undefined;
    const response = ready
      ? await ready.catch(() => fetchBootstrap(initData))
      : await fetchBootstrap(initData);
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
    if (request.keepalive) {
      init.keepalive = true;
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
