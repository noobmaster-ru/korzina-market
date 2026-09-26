import { redactBotToken, sanitizeError } from './redact.ts';

/** Заголовок с секретом ретранслятора; его проверяет Caddy на NL (§13.2). */
export const RELAY_KEY_HEADER = 'x-relay-key';

/** Прямой доступ к Telegram (локальная разработка): секрет ретранслятора туда не отправляем. */
const TELEGRAM_API_HOST = 'api.telegram.org';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ParseApiRootsOptions {
  /** Разрешить `http://` для localhost — только тесты с локальным сервером. */
  readonly allowLoopbackHttp?: boolean;
}

/**
 * Разбирает `TG_API_ROOTS`: корни через запятую, по убыванию приоритета (§13.2).
 * Возвращает нормализованные корни без хвостового слэша (grammY иначе бросает).
 * Ошибки не содержат токен, даже если его по ошибке вписали в URL.
 */
export function parseApiRoots(value: string, options: ParseApiRootsOptions = {}): string[] {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (items.length === 0) {
    throw new Error('TG_API_ROOTS: список корней Bot API пуст');
  }
  const roots = items.map((item) => normalizeApiRoot(item, options));
  const seen = new Set<string>();
  for (const root of roots) {
    if (seen.has(root)) {
      throw new Error(`TG_API_ROOTS: корень ${root} указан дважды`);
    }
    seen.add(root);
  }
  return roots;
}

function normalizeApiRoot(item: string, options: ParseApiRootsOptions): string {
  const shown = redactBotToken(item);
  if (shown !== item) {
    throw new Error(`TG_API_ROOTS: в «${shown}» похоже на токен бота — укажите только корень`);
  }
  let url: URL;
  try {
    url = new URL(item);
  } catch {
    throw new Error(`TG_API_ROOTS: «${shown}» — не URL`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`TG_API_ROOTS: «${shown}» — логин, пароль, query и # не допускаются`);
  }
  const httpAllowed = options.allowLoopbackHttp === true && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpAllowed)) {
    throw new Error(`TG_API_ROOTS: «${shown}» — нужен https://`);
  }
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
}

/** Нужно ли слать секрет ретранслятора на этот корень. */
export function shouldSendRelayKey(root: string, relaySecret: string | undefined): boolean {
  return Boolean(relaySecret) && new URL(root).hostname !== TELEGRAM_API_HOST;
}

export interface ApiRootStatus {
  readonly root: string;
  /** `null` — ещё не проверяли. */
  readonly healthy: boolean | null;
  readonly lastCheckedAt: Date | null;
  /** Причина последнего отказа, без токена. */
  readonly lastError: string | null;
  readonly latencyMs: number | null;
}

/** События для логов и метрик. Ни одно поле не содержит токен. */
export type ApiRootPoolEvent =
  | { readonly type: 'root_down'; readonly root: string; readonly error: string }
  | { readonly type: 'root_up'; readonly root: string; readonly latencyMs: number }
  | { readonly type: 'switched'; readonly from: string; readonly to: string }
  | { readonly type: 'all_down'; readonly roots: readonly string[] };

export interface ApiRootPoolOptions {
  /** Корни после `parseApiRoots`, по убыванию приоритета. */
  readonly roots: readonly string[];
  readonly token: string;
  /** Секрет ретранслятора (`TG_RELAY_SECRET`); пустой — заголовок не шлём. */
  readonly relaySecret?: string | undefined;
  /** Период фоновой проверки. */
  readonly intervalMs?: number;
  /** Таймаут одного health-check. */
  readonly timeoutMs?: number;
  readonly fetch?: typeof globalThis.fetch;
  readonly onEvent?: (event: ApiRootPoolEvent) => void;
}

export interface ApiRootPool {
  readonly roots: readonly string[];
  /** Текущий корень: первый живой по порядку; пока проверок не было — основной. */
  current(): string;
  status(): readonly ApiRootStatus[];
  /** Один раунд проверки всех корней параллельно. Не бросает; параллельные вызовы склеиваются. */
  check(): Promise<void>;
  /** Внеочередная проверка, например после сетевой ошибки запроса. */
  triggerCheck(): void;
  /** Сразу проверка, затем каждые `intervalMs` на unref-таймере (не держит процесс). */
  start(): void;
  /** Останавливает таймер и прерывает текущую проверку. */
  stop(): void;
}

export const DEFAULT_HEALTH_INTERVAL_MS = 30_000;
export const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;

interface MutableRootStatus {
  root: string;
  healthy: boolean | null;
  lastCheckedAt: Date | null;
  lastError: string | null;
  latencyMs: number | null;
}

/**
 * Пул корней Bot API с health-check через `getMe` (§4 принцип 2, §13.2): основной ретранслятор,
 * затем запасные. Выбирается первый живой по порядку, поэтому пул сам возвращается
 * на основной, когда тот оживает. Если лежат все — остаёмся на текущем.
 */
export function createApiRootPool(options: ApiRootPoolOptions): ApiRootPool {
  const roots = [...options.roots];
  if (roots.length === 0) {
    throw new Error('ApiRootPool: нужен хотя бы один корень');
  }
  const { token, relaySecret, onEvent } = options;
  const intervalMs = options.intervalMs ?? DEFAULT_HEALTH_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const fetchFn = options.fetch ?? globalThis.fetch;

  const states: MutableRootStatus[] = roots.map((root) => ({
    root,
    healthy: null,
    lastCheckedAt: null,
    lastError: null,
    latencyMs: null,
  }));
  let currentIndex = 0;
  let allDown = false;
  let inFlight: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let lifecycle = new AbortController();

  const emit = (event: ApiRootPoolEvent): void => {
    try {
      onEvent?.(event);
    } catch {
      // Сбой логгера не должен ломать выбор корня.
    }
  };

  async function probe(state: MutableRootStatus, stopSignal: AbortSignal): Promise<void> {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onStop = (): void => controller.abort();
    stopSignal.addEventListener('abort', onStop, { once: true });
    const started = performance.now();
    let error: string | null = null;
    try {
      const headers = new Headers();
      if (shouldSendRelayKey(state.root, relaySecret)) {
        headers.set(RELAY_KEY_HEADER, relaySecret as string);
      }
      const response = await fetchFn(`${state.root}/bot${token}/getMe`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      error = describeGetMe(response.status, await response.text());
    } catch (cause) {
      error = timedOut ? `таймаут ${timeoutMs} мс` : describeError(cause);
    } finally {
      clearTimeout(timeout);
      stopSignal.removeEventListener('abort', onStop);
    }
    if (stopSignal.aborted) {
      // Проверку прервал stop(): результат ничего не говорит о корне.
      return;
    }
    const safeError = error === null ? null : redactBotToken(error, token);
    const latencyMs = Math.round(performance.now() - started);
    const wasHealthy = state.healthy;
    state.lastCheckedAt = new Date();
    if (safeError === null) {
      state.healthy = true;
      state.lastError = null;
      state.latencyMs = latencyMs;
      if (wasHealthy === false) {
        emit({ type: 'root_up', root: state.root, latencyMs });
      }
    } else {
      state.healthy = false;
      state.lastError = safeError;
      state.latencyMs = null;
      if (wasHealthy !== false) {
        emit({ type: 'root_down', root: state.root, error: safeError });
      }
    }
  }

  function select(): void {
    const firstHealthy = states.findIndex((state) => state.healthy === true);
    if (firstHealthy === -1) {
      if (!allDown && states.every((state) => state.healthy === false)) {
        allDown = true;
        emit({ type: 'all_down', roots });
      }
      return;
    }
    allDown = false;
    if (firstHealthy !== currentIndex) {
      const from = roots[currentIndex] as string;
      currentIndex = firstHealthy;
      emit({ type: 'switched', from, to: roots[currentIndex] as string });
    }
  }

  function check(): Promise<void> {
    if (inFlight !== null) {
      return inFlight;
    }
    const stopSignal = lifecycle.signal;
    if (stopSignal.aborted) {
      return Promise.resolve();
    }
    inFlight = Promise.all(states.map((state) => probe(state, stopSignal)))
      .then(() => {
        if (!stopSignal.aborted) {
          select();
        }
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  function scheduleNext(): void {
    if (!running) {
      return;
    }
    timer = setTimeout(() => {
      void check().finally(scheduleNext);
    }, intervalMs);
    timer.unref();
  }

  return {
    roots,
    current: () => roots[currentIndex] as string,
    status: () => states.map((state) => ({ ...state })),
    check,
    triggerCheck() {
      void check();
    },
    start() {
      if (running) {
        return;
      }
      running = true;
      if (lifecycle.signal.aborted) {
        lifecycle = new AbortController();
      }
      void check().finally(scheduleNext);
    },
    stop() {
      running = false;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      lifecycle.abort();
    },
  };
}

/** `null` — корень жив: HTTP 2xx и `{"ok": true}` от Bot API. */
function describeGetMe(status: number, body: string): string | null {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    // Не JSON — например, 403 от Caddy на неверный секрет.
  }
  const ok = (parsed as { ok?: unknown } | null)?.ok === true;
  if (status >= 200 && status < 300 && ok) {
    return null;
  }
  const description = (parsed as { description?: unknown } | null)?.description;
  return typeof description === 'string' ? `HTTP ${status}: ${description}` : `HTTP ${status}`;
}

function describeError(error: unknown): string {
  const safe = sanitizeError(error);
  const cause = safe.cause instanceof Error ? `: ${safe.cause.message}` : '';
  return `${safe.message}${cause}`;
}
