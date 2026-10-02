import { bootstrapRoute, tmaAuthorization } from '@tema/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, BOOTSTRAP_PATH, createApiClient } from '../src/api/client.ts';

const INIT_DATA = 'query_id=q&user=%7B%22id%22%3A1%7D&auth_date=1&signature=&hash=h';

function bootstrapBody(token: string) {
  return {
    session: { token, expires_at: '2026-09-27T00:00:00.000Z' },
    user: {
      id: '0192f2a4-0000-7000-8000-000000000000',
      currency: 'RUB',
      identity: {
        platform: 'telegram',
        username: null,
        first_name: 'Тест',
        last_name: null,
        language_code: 'ru',
      },
    },
    bot_started: false,
    allows_write_to_pm: false,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const unauthorized = () =>
  json(401, { error: { code: 'unauthorized', message: 'session expired' } });

/**
 * Фейковый API: bootstrap выдаёт токены token-1, token-2…; /api/v1/ping отвечает
 * 200 только на токены из `valid`.
 */
function fakeApi(options: { valid?: (token: string) => boolean; bootstrapStatus?: number } = {}) {
  let issued = 0;
  const log: string[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('Authorization') ?? '';
    log.push(`${url} ${auth}`);
    await Promise.resolve();
    if (url === BOOTSTRAP_PATH) {
      if (options.bootstrapStatus) {
        return json(options.bootstrapStatus, {
          error: { code: 'init_data_expired', message: 'auth_date too old' },
        });
      }
      issued += 1;
      return json(200, bootstrapBody(`token-${issued}`));
    }
    const token = auth.replace(/^Bearer /, '');
    return (options.valid ?? (() => true))(token) ? json(200, { ok: token }) : unauthorized();
  });
  const bootstraps = () => log.filter((line) => line.startsWith(BOOTSTRAP_PATH)).length;
  return { fetch: fetch as unknown as typeof globalThis.fetch, log, bootstraps };
}

describe('bootstrap (§6.1 п. 1)', () => {
  it('GET /api/v1/bootstrap с Authorization: tma <initData> — как в @tema/contracts', async () => {
    const api = fakeApi();
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });

    const data = await client.bootstrap();

    expect(BOOTSTRAP_PATH).toBe(bootstrapRoute.path);
    expect(api.log).toEqual([`${bootstrapRoute.path} ${tmaAuthorization(INIT_DATA)}`]);
    expect(data.session.token).toBe('token-1');
  });

  it('параллельные вызовы — один запрос', async () => {
    const api = fakeApi();
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });

    await Promise.all([client.bootstrap(), client.bootstrap(), client.bootstrap()]);

    expect(api.bootstraps()).toBe(1);
  });

  it('без initData — ошибка без сетевого запроса', async () => {
    const api = fakeApi();
    const client = createApiClient({ getInitData: () => undefined, fetch: api.fetch });

    await expect(client.bootstrap()).rejects.toMatchObject({ status: 401 });
    expect(api.log).toEqual([]);
  });
});

describe('request (§6.1 п. 3)', () => {
  it('различает ошибки корзины/одиночного поиска и не использует неизвестные коды', async () => {
    for (const code of ['basket_too_large', 'catalog_changed', 'unknown']) {
      const client = createApiClient({
        getInitData: () => INIT_DATA,
        fetch: async (input) =>
          String(input) === BOOTSTRAP_PATH
            ? json(200, bootstrapBody('token'))
            : json(503, { status: 'failed', code }),
      });
      try {
        await client.request('/api/v1/search/by-basket');
        throw new Error('expected failure');
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        if (!(error instanceof ApiError)) throw error;
        expect(error.basketCode).toBe(code === 'unknown' ? undefined : code);
        expect(error.linkCode).toBe(code === 'catalog_changed' ? code : undefined);
      }
    }
  });
  it('ходит с Bearer; без сессии сначала делает bootstrap', async () => {
    const api = fakeApi();
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });

    await expect(client.request('/api/v1/ping')).resolves.toEqual({ ok: 'token-1' });
    expect(api.log).toEqual([`${BOOTSTRAP_PATH} tma ${INIT_DATA}`, '/api/v1/ping Bearer token-1']);
  });

  it('на 401 молча повторяет bootstrap ровно один раз и повторяет запрос', async () => {
    const api = fakeApi({ valid: (token) => token !== 'token-1' });
    const onBootstrap = vi.fn();
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch, onBootstrap });

    await expect(client.request('/api/v1/ping')).resolves.toEqual({ ok: 'token-2' });
    expect(api.log).toEqual([
      `${BOOTSTRAP_PATH} tma ${INIT_DATA}`,
      '/api/v1/ping Bearer token-1',
      `${BOOTSTRAP_PATH} tma ${INIT_DATA}`,
      '/api/v1/ping Bearer token-2',
    ]);
    // Свежий ответ bootstrap уходит в кэш приложения.
    expect(onBootstrap).toHaveBeenLastCalledWith(
      expect.objectContaining({ session: expect.objectContaining({ token: 'token-2' }) }),
    );
  });

  it('второй 401 подряд — ошибка, а не цикл', async () => {
    const api = fakeApi({ valid: () => false });
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });

    const error = await client.request('/api/v1/ping').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(api.bootstraps()).toBe(2); // начальный + один повтор
  });

  it('несколько запросов с протухшей сессией — один повторный bootstrap на всех', async () => {
    const api = fakeApi({ valid: (token) => token !== 'token-1' });
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });
    await client.bootstrap();

    const results = await Promise.all([
      client.request('/api/v1/ping'),
      client.request('/api/v1/ping'),
      client.request('/api/v1/ping'),
    ]);

    expect(results).toEqual([{ ok: 'token-2' }, { ok: 'token-2' }, { ok: 'token-2' }]);
    expect(api.bootstraps()).toBe(2);
  });

  it('bootstrap отвечает 401 (initData просрочен) — ошибка без повторов', async () => {
    const api = fakeApi({ bootstrapStatus: 401 });
    const client = createApiClient({ getInitData: () => INIT_DATA, fetch: api.fetch });

    await expect(client.request('/api/v1/ping')).rejects.toMatchObject({
      status: 401,
      code: 'init_data_expired',
    });
    expect(api.bootstraps()).toBe(1);
  });

  it('прочие ошибки — ApiError с кодом из тела', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === BOOTSTRAP_PATH
        ? json(200, bootstrapBody('token-1'))
        : json(402, { error: { code: 'payment_required', message: 'no access' } }),
    );
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    await expect(client.request('/api/v1/suppliers')).rejects.toMatchObject({
      status: 402,
      code: 'payment_required',
    });
  });
});

describe('ранний bootstrap из index.html (§5.3)', () => {
  const early = (response: Promise<Response>, initData = INIT_DATA) => ({ initData, response });

  it('первый bootstrap берёт готовый ответ — своего запроса нет', async () => {
    const api = fakeApi();
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: api.fetch,
      earlyBootstrap: early(Promise.resolve(json(200, bootstrapBody('early')))),
    });

    expect((await client.bootstrap()).session.token).toBe('early');
    expect(api.bootstraps()).toBe(0);
    await expect(client.request('/api/v1/ping')).resolves.toEqual({ ok: 'early' });
  });

  it('повторный bootstrap (сессия истекла) — новым запросом, не прежним ответом', async () => {
    const api = fakeApi({ valid: (token) => token !== 'early' });
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: api.fetch,
      earlyBootstrap: early(Promise.resolve(json(200, bootstrapBody('early')))),
    });

    await expect(client.request('/api/v1/ping')).resolves.toEqual({ ok: 'token-1' });
    expect(api.bootstraps()).toBe(1);
  });

  it('initData другой — ранний ответ не берётся', async () => {
    const api = fakeApi();
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: api.fetch,
      earlyBootstrap: early(Promise.resolve(json(200, bootstrapBody('early'))), 'other'),
    });

    expect((await client.bootstrap()).session.token).toBe('token-1');
  });

  it('ранний запрос упал (сеть) — обычный запрос', async () => {
    const api = fakeApi();
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: api.fetch,
      earlyBootstrap: early(Promise.reject(new TypeError('Failed to fetch'))),
    });

    expect((await client.bootstrap()).session.token).toBe('token-1');
    expect(api.bootstraps()).toBe(1);
  });

  it('ранний ответ — ошибка API: та же ошибка, что у обычного запроса', async () => {
    const api = fakeApi();
    const client = createApiClient({
      getInitData: () => INIT_DATA,
      fetch: api.fetch,
      earlyBootstrap: early(
        Promise.resolve(json(403, { error: { code: 'forbidden', message: 'нет доступа' } })),
      ),
    });

    await expect(client.bootstrap()).rejects.toMatchObject({ status: 403, code: 'forbidden' });
    expect(api.bootstraps()).toBe(0);
  });
});
