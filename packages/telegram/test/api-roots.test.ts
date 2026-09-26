import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type ApiRootPool,
  type ApiRootPoolEvent,
  createApiRootPool,
  parseApiRoots,
  RELAY_KEY_HEADER,
} from '../src/index.ts';
import { BOT_TOKEN, RELAY_SECRET } from './fixtures.ts';

describe('parseApiRoots', () => {
  it('разбирает список по порядку и убирает хвостовой слэш', () => {
    expect(
      parseApiRoots(' https://tg-relay.example.ru/ ,https://TG-Relay-KZ.example.kz:8443/tg/, '),
    ).toEqual(['https://tg-relay.example.ru', 'https://tg-relay-kz.example.kz:8443/tg']);
  });

  it('требует https; http — только loopback и только по флагу', () => {
    expect(() => parseApiRoots('http://relay.example.ru')).toThrow(/https/);
    expect(() => parseApiRoots('http://127.0.0.1:8081')).toThrow(/https/);
    expect(parseApiRoots('http://127.0.0.1:8081/', { allowLoopbackHttp: true })).toEqual([
      'http://127.0.0.1:8081',
    ]);
    expect(() => parseApiRoots('http://relay.example.ru', { allowLoopbackHttp: true })).toThrow();
    expect(() => parseApiRoots('ftp://relay.example.ru')).toThrow();
  });

  it('отвергает пустой список, дубли, логин/пароль, query и не-URL', () => {
    expect(() => parseApiRoots(' , ')).toThrow(/пуст/);
    expect(() => parseApiRoots('https://a.example, https://a.example/')).toThrow(/дважды/);
    expect(() => parseApiRoots('https://user:pass@a.example')).toThrow();
    expect(() => parseApiRoots('https://a.example?x=1')).toThrow();
    expect(() => parseApiRoots('not a url')).toThrow(/не URL/);
  });

  it('не пропускает токен в корне и не печатает его в ошибке', () => {
    let message = '';
    try {
      parseApiRoots(`https://api.telegram.org/bot${BOT_TOKEN}`);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/токен/);
    expect(message).not.toContain(BOT_TOKEN);
    expect(message).toContain('bot***');
  });
});

type Behaviour = 'up' | 'down-http' | 'down-throw' | 'hang' | 'unauthorized';

interface FakeNet {
  readonly fetch: typeof globalThis.fetch;
  readonly calls: { url: string; relayKey: string | null }[];
  set(root: string, behaviour: Behaviour): void;
}

/** Подменённый fetch: поведение задаётся по корню, внешней сети нет. */
function fakeNet(initial: Record<string, Behaviour>): FakeNet {
  const behaviours = new Map(Object.entries(initial));
  const calls: FakeNet['calls'] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, relayKey: new Headers(init?.headers).get(RELAY_KEY_HEADER) });
    const root = [...behaviours.keys()].find((key) => url.startsWith(`${key}/`));
    switch (root === undefined ? 'down-throw' : behaviours.get(root)) {
      case 'up':
        return Response.json({ ok: true, result: { id: 1, is_bot: true, first_name: 'bot' } });
      case 'unauthorized':
        return Response.json(
          { ok: false, error_code: 401, description: 'Unauthorized' },
          {
            status: 401,
          },
        );
      case 'down-http':
        return new Response('<html>502 Bad Gateway</html>', { status: 502 });
      case 'hang':
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      default:
        // Так пишет ошибку node-fetch: URL с токеном прямо в message.
        throw new TypeError(`request to ${url} failed, reason: connect ECONNREFUSED`);
    }
  }) as typeof globalThis.fetch;
  return { fetch, calls, set: (root, behaviour) => behaviours.set(root, behaviour) };
}

const PRIMARY = 'https://tg-relay.example.ru';
const BACKUP = 'https://tg-relay-kz.example.kz';

const pools: ApiRootPool[] = [];
afterEach(() => {
  for (const pool of pools.splice(0)) pool.stop();
});

function makePool(net: FakeNet, extra: Partial<Parameters<typeof createApiRootPool>[0]> = {}) {
  const events: ApiRootPoolEvent[] = [];
  const pool = createApiRootPool({
    roots: [PRIMARY, BACKUP],
    token: BOT_TOKEN,
    relaySecret: RELAY_SECRET,
    fetch: net.fetch,
    timeoutMs: 200,
    onEvent: (event) => events.push(event),
    ...extra,
  });
  pools.push(pool);
  return { pool, events };
}

describe('createApiRootPool', () => {
  it('до первой проверки отдаёт основной корень', () => {
    const { pool } = makePool(fakeNet({}));
    expect(pool.current()).toBe(PRIMARY);
    expect(pool.status().every((s) => s.healthy === null)).toBe(true);
  });

  it('переключается на запасной и возвращается на основной, когда тот ожил', async () => {
    const net = fakeNet({ [PRIMARY]: 'down-http', [BACKUP]: 'up' });
    const { pool, events } = makePool(net);

    await pool.check();
    expect(pool.current()).toBe(BACKUP);
    expect(events).toEqual([
      { type: 'root_down', root: PRIMARY, error: 'HTTP 502' },
      { type: 'switched', from: PRIMARY, to: BACKUP },
    ]);

    net.set(PRIMARY, 'up');
    events.length = 0;
    await pool.check();
    expect(pool.current()).toBe(PRIMARY);
    expect(events).toEqual([
      { type: 'root_up', root: PRIMARY, latencyMs: expect.any(Number) },
      { type: 'switched', from: BACKUP, to: PRIMARY },
    ]);
  });

  it('ответ Bot API с ok:false — корень считается нерабочим', async () => {
    const net = fakeNet({ [PRIMARY]: 'unauthorized', [BACKUP]: 'up' });
    const { pool } = makePool(net);
    await pool.check();
    expect(pool.status()[0]).toMatchObject({ healthy: false, lastError: 'HTTP 401: Unauthorized' });
    expect(pool.current()).toBe(BACKUP);
  });

  it('таймаут health-check помечает корень недоступным', async () => {
    const net = fakeNet({ [PRIMARY]: 'hang', [BACKUP]: 'up' });
    const { pool } = makePool(net, { timeoutMs: 30 });
    const started = performance.now();
    await pool.check();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(pool.status()[0]).toMatchObject({ healthy: false, lastError: 'таймаут 30 мс' });
    expect(pool.current()).toBe(BACKUP);
  });

  it('если лежат все — остаётся на текущем и сообщает all_down один раз', async () => {
    const net = fakeNet({ [PRIMARY]: 'down-throw', [BACKUP]: 'down-http' });
    const { pool, events } = makePool(net);
    await pool.check();
    await pool.check();
    expect(pool.current()).toBe(PRIMARY);
    expect(events.filter((e) => e.type === 'all_down')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'root_down')).toHaveLength(2);
  });

  it('ни события, ни статус не содержат токен', async () => {
    const net = fakeNet({ [PRIMARY]: 'down-throw', [BACKUP]: 'down-throw' });
    const { pool, events } = makePool(net);
    await pool.check();

    const dump = JSON.stringify({ events, status: pool.status() });
    expect(net.calls[0]?.url).toContain(BOT_TOKEN);
    expect(dump).not.toContain(BOT_TOKEN);
    expect(dump).toContain('bot***');
  });

  it('health-check шлёт секрет ретранслятору, но не в api.telegram.org', async () => {
    const direct = 'https://api.telegram.org';
    const net = fakeNet({ [PRIMARY]: 'up', [direct]: 'up' });
    const { pool } = makePool(net, { roots: [PRIMARY, direct] });
    await pool.check();

    const byRoot = (root: string) => net.calls.find((c) => c.url.startsWith(root));
    expect(byRoot(PRIMARY)).toEqual({
      url: `${PRIMARY}/bot${BOT_TOKEN}/getMe`,
      relayKey: RELAY_SECRET,
    });
    expect(byRoot(direct)?.relayKey).toBeNull();
  });

  it('параллельные check() склеиваются в один раунд', async () => {
    const net = fakeNet({ [PRIMARY]: 'up', [BACKUP]: 'up' });
    const { pool } = makePool(net);
    await Promise.all([pool.check(), pool.check(), pool.check()]);
    expect(net.calls).toHaveLength(2);
  });

  it('start() проверяет периодически, stop() останавливает', async () => {
    const net = fakeNet({ [PRIMARY]: 'up', [BACKUP]: 'up' });
    const { pool } = makePool(net, { intervalMs: 15 });
    pool.start();
    await sleep(100);
    pool.stop();
    const afterStop = net.calls.length;
    expect(afterStop).toBeGreaterThanOrEqual(6);
    await sleep(60);
    expect(net.calls.length).toBe(afterStop);
  });

  it('stop() прерывает текущую проверку, не портя статус', async () => {
    const net = fakeNet({ [PRIMARY]: 'hang', [BACKUP]: 'hang' });
    const { pool, events } = makePool(net, { timeoutMs: 10_000 });
    const round = pool.check();
    pool.stop();
    await round;
    expect(pool.status().every((s) => s.healthy === null)).toBe(true);
    expect(events).toEqual([]);
  });

  it('падение колбэка событий не ломает пул', async () => {
    const net = fakeNet({ [PRIMARY]: 'down-http', [BACKUP]: 'up' });
    const { pool } = makePool(net, {
      onEvent: () => {
        throw new Error('logger down');
      },
    });
    await expect(pool.check()).resolves.toBeUndefined();
    expect(pool.current()).toBe(BACKUP);
  });
});
