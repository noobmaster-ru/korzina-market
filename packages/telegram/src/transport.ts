import type { ApiClientOptions } from 'grammy';
import { type ApiRootPool, RELAY_KEY_HEADER, shouldSendRelayKey } from './api-roots.ts';
import { sanitizeError } from './redact.ts';

export interface BotApiTransportOptions {
  readonly token: string;
  readonly pool: ApiRootPool;
  /** Секрет ретранслятора (`TG_RELAY_SECRET`); пустой — заголовок не шлём. */
  readonly relaySecret?: string | undefined;
  /** Нижележащий fetch; по умолчанию глобальный (undici в Node 24). */
  readonly fetch?: typeof globalThis.fetch;
  /**
   * Таймаут запроса к Bot API в секундах (grammY по умолчанию ждёт 500 с). ТСПУ режет
   * соединения молча, поэтому боту стоит задать значение чуть больше таймаута long polling.
   */
  readonly timeoutSeconds?: number;
}

/** Сигнатура, в которой grammY вызывает `client.fetch`. */
export type RelayFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface BotApiTransport {
  /** Для `new Bot(token, { client })` и `new Api(token, client)`. */
  readonly clientOptions: ApiClientOptions;
  /** fetch с заголовком ретранслятора и без токена в ошибках. */
  readonly fetch: RelayFetch;
  /**
   * Скачивание файла по `file_path` из `getFile` через текущий корень (`/file/bot<token>/…`, §13.2).
   * URL с токеном наружу не отдаём, чтобы он не попал в логи.
   */
  fetchFile(filePath: string, init?: { readonly signal?: AbortSignal }): Promise<Response>;
}

/**
 * Транспорт Bot API через ретранслятор (§4 принцип 2, §13.2).
 *
 * Секрет уходит через `client.fetch`, а не `client.baseFetchConfig.headers`: grammY 1.46 собирает
 * запрос как `{ ...baseFetchConfig, signal, ...payload }`, и `headers` из payload перетирают
 * заголовки из `baseFetchConfig` (в типе 1.46 `headers` там вообще исключён). Проверено тестом
 * `transport.test.ts`.
 */
export function createBotApiTransport(options: BotApiTransportOptions): BotApiTransport {
  const { token, pool, relaySecret } = options;
  const baseFetch = options.fetch ?? globalThis.fetch;

  const relayFetch: RelayFetch = async (input, init = {}) => {
    // node-fetch-опции grammY (`agent`, `compress`) для undici бессмысленны.
    const {
      agent: _agent,
      compress: _compress,
      signal,
      headers,
      ...rest
    } = init as RequestInit & {
      agent?: unknown;
      compress?: unknown;
    };
    const bridged = bridgeAbortSignal(signal);
    try {
      // Всё, что может бросить с URL в тексте (включая `new URL`), — внутри try: ошибка вычищается.
      const url = typeof input === 'string' ? input : input.href;
      const merged = new Headers(headers);
      if (shouldSendRelayKey(url, relaySecret)) {
        merged.set(RELAY_KEY_HEADER, relaySecret as string);
      }
      const response = await baseFetch(url, { ...rest, headers: merged, signal: bridged.signal });
      if (!response.ok && !isJson(response)) {
        // Ответ не от Bot API (у него ошибки в JSON), а от ретранслятора или сети между нами.
        await response.body?.cancel();
        pool.triggerCheck();
        throw Object.assign(new Error(`Корень Bot API ответил ${response.status}`), {
          status: response.status,
          statusText: response.statusText,
        });
      }
      // Мост нельзя снять сейчас: grammY читает тело (`res.json()`) уже после возврата, и
      // таймаут или runner.stop() во время чтения должны оборвать сокет. Иначе при обрыве
      // ответа посреди тела (ТСПУ) сокет висит до bodyTimeout undici (300 с), а stop() бота —
      // до таймаута запроса. Снимаем, когда тело дочитано, оборвано или отменено.
      return bridged.bridged ? releaseWhenBodySettles(response, bridged.dispose) : response;
    } catch (error) {
      bridged.dispose();
      if (!bridged.signal?.aborted && !(error as { status?: unknown } | null)?.status) {
        pool.triggerCheck();
      }
      throw sanitizeError(error, token);
    }
  };

  const clientOptions: ApiClientOptions = {
    // grammY проверяет формат apiRoot; фактический корень на каждый запрос выбирает buildUrl.
    apiRoot: pool.roots[0] as string,
    buildUrl: (_root, botToken, method, env) =>
      `${pool.current()}/bot${botToken}/${env === 'test' ? 'test/' : ''}${method}`,
    // В d.ts grammY это тип node-fetch; фактически вызывается как (url, init) → Response.
    fetch: relayFetch as unknown as NonNullable<ApiClientOptions['fetch']>,
    sensitiveLogs: false,
    ...(options.timeoutSeconds === undefined ? {} : { timeoutSeconds: options.timeoutSeconds }),
  };

  return {
    clientOptions,
    fetch: relayFetch,
    fetchFile(filePath, init = {}) {
      const path = filePath.replace(/^\/+/, '');
      return relayFetch(`${pool.current()}/file/bot${token}/${path}`, {
        method: 'GET',
        ...(init.signal === undefined ? {} : { signal: init.signal }),
      });
    },
  };
}

function isJson(response: Response): boolean {
  return response.headers.get('content-type')?.includes('application/json') ?? false;
}

interface EventTargetLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

interface BridgedSignal {
  readonly signal: AbortSignal | undefined;
  /** true — на чужом сигнале висит слушатель, и его нужно снять через `dispose`. */
  readonly bridged: boolean;
  /** Снимает слушатель с чужого сигнала. Идемпотентен. */
  readonly dispose: () => void;
}

/**
 * grammY в Node берёт AbortController из полифилла `abort-controller`, а undici принимает
 * только нативный AbortSignal («Expected signal to be an instance of AbortSignal»).
 *
 * Слушатель на чужом сигнале живёт, пока запрос не завершён: до ошибки fetch или до конца
 * тела ответа ({@link releaseWhenBodySettles}), — иначе на долгоживущем сигнале (публичный
 * `transport.fetch`) слушатели копились бы. Нативный AbortSignal (например, в `fetchFile`)
 * передаётся как есть, без моста.
 */
function bridgeAbortSignal(signal: unknown): BridgedSignal {
  if (signal === undefined || signal === null) {
    return { signal: undefined, bridged: false, dispose: () => {} };
  }
  if (signal instanceof AbortSignal) {
    return { signal, bridged: false, dispose: () => {} };
  }
  const foreign = signal as EventTargetLike;
  const controller = new AbortController();
  if (foreign.aborted) {
    controller.abort();
    return { signal: controller.signal, bridged: false, dispose: () => {} };
  }
  const onAbort = (): void => controller.abort();
  foreign.addEventListener('abort', onAbort);
  let disposed = false;
  return {
    signal: controller.signal,
    bridged: true,
    dispose: () => {
      if (!disposed) {
        disposed = true;
        foreign.removeEventListener('abort', onAbort);
      }
    },
  };
}

/**
 * Ответ с тем же статусом, заголовками и телом, но `release` вызывается, когда тело дочитано,
 * оборвано (abort, обрыв сети) или отменено потребителем. До этого abort чужого сигнала
 * по-прежнему доходит до сокета. `url` нового ответа пуст: в исходном был токен бота.
 *
 * Как и с обычным fetch, тело нужно дочитать или отменить (`body.cancel()`): брошенное
 * непрочитанным держит и сокет, и слушатель, пока не сработает abort.
 */
function releaseWhenBodySettles(response: Response, release: () => void): Response {
  const source = response.body;
  if (source === null) {
    // Тела нет (204, HEAD): запрос уже завершён.
    release();
    return response;
  }
  const reader = source.getReader();
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            release();
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          release();
          controller.error(error);
        }
      },
      async cancel(reason) {
        release();
        await reader.cancel(reason);
      },
    },
    // Без упреждающего чтения: тело читается только по запросу потребителя, как у исходного.
    { highWaterMark: 0 },
  );
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
