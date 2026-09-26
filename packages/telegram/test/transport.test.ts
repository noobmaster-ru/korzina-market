import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { Api, Bot, InputFile } from 'grammy';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type ApiRootPool,
  createApiRootPool,
  createBotApiTransport,
  parseApiRoots,
  RELAY_KEY_HEADER,
} from '../src/index.ts';
import { BOT_TOKEN, RELAY_SECRET } from './fixtures.ts';

interface SeenRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

interface FakeRelay {
  readonly root: string;
  readonly requests: SeenRequest[];
  /**
   * Режим: как настоящий Bot API, как упавший ретранслятор (502 text/html) или 403 от Caddy;
   * `hang` — не отвечает вовсе; `stall-body` — отдаёт 200 и начало JSON, а конец тела — никогда
   * (обрыв ответа посреди тела, как делает ТСПУ).
   */
  mode: 'ok' | 'bad-gateway' | 'forbidden' | 'hang' | 'stall-body';
  /** Сколько запросов клиент оборвал сам (abort дошёл до сокета). */
  aborted: number;
  close(): Promise<void>;
}

const servers: Server[] = [];
const pools: ApiRootPool[] = [];

afterEach(async () => {
  for (const pool of pools.splice(0)) pool.stop();
  await Promise.all(
    servers.splice(0).map(async (server) => {
      server.closeAllConnections();
      if (server.listening) {
        server.close();
        await once(server, 'close');
      }
    }),
  );
});

/** Локальный ретранслятор на 127.0.0.1: пишет, что к нему пришло. Внешней сети нет. */
async function startRelay(): Promise<FakeRelay> {
  const relay: FakeRelay = {
    root: '',
    requests: [],
    mode: 'ok',
    aborted: 0,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      relay.requests.push({
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      if (relay.mode === 'hang' || relay.mode === 'stall-body') {
        res.on('close', () => {
          if (!res.writableEnded) relay.aborted += 1;
        });
        if (relay.mode === 'stall-body') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.write('{"ok":true,"result":');
        }
        return;
      }
      if (relay.mode === 'bad-gateway') {
        res.writeHead(502, { 'content-type': 'text/html' }).end('<html>502</html>');
        return;
      }
      if (relay.mode === 'forbidden') {
        res.writeHead(403, { 'content-type': 'text/plain' }).end('forbidden');
        return;
      }
      if (req.url?.includes('/file/')) {
        res.writeHead(200, { 'content-type': 'image/jpeg' }).end('JPEGDATA');
        return;
      }
      const method = req.url?.split('/').at(-1);
      const result =
        method === 'getMe'
          ? { id: 7012345678, is_bot: true, first_name: 'tema', username: 'tema_test_bot' }
          : { message_id: 1, date: 0, chat: { id: 1, type: 'private' } };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result }));
    });
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return Object.assign(relay, { root: `http://127.0.0.1:${port}` });
}

function setup(roots: string[], extra: { timeoutSeconds?: number } = {}) {
  const pool = createApiRootPool({
    roots: parseApiRoots(roots.join(','), { allowLoopbackHttp: true }),
    token: BOT_TOKEN,
    relaySecret: RELAY_SECRET,
    timeoutMs: 1000,
  });
  pools.push(pool);
  const transport = createBotApiTransport({
    token: BOT_TOKEN,
    pool,
    relaySecret: RELAY_SECRET,
    ...extra,
  });
  const bot = new Bot(BOT_TOKEN, { client: transport.clientOptions });
  return { pool, transport, bot };
}

describe('createBotApiTransport + grammY 1.46', () => {
  it('контроль: grammY перетирает headers из baseFetchConfig — поэтому свой fetch', async () => {
    const relay = await startRelay();
    const api = new Api(BOT_TOKEN, {
      apiRoot: relay.root,
      // В типе 1.46 headers исключён; проверяем фактическое поведение.
      baseFetchConfig: { headers: { [RELAY_KEY_HEADER]: RELAY_SECRET } } as object,
    });
    await api.getMe();
    expect(relay.requests[0]?.headers[RELAY_KEY_HEADER]).toBeUndefined();
  });

  it('X-Relay-Key реально уходит в HTTP-запрос: JSON и multipart', async () => {
    const relay = await startRelay();
    const { bot } = setup([relay.root]);

    const me = await bot.api.getMe();
    await bot.api.sendDocument(1, new InputFile(Buffer.from('hello'), 'hello.txt'));

    expect(me.username).toBe('tema_test_bot');
    expect(relay.requests.map((r) => [r.method, r.url, r.headers[RELAY_KEY_HEADER]])).toEqual([
      ['POST', `/bot${BOT_TOKEN}/getMe`, RELAY_SECRET],
      ['POST', `/bot${BOT_TOKEN}/sendDocument`, RELAY_SECRET],
    ]);
    expect(relay.requests[1]?.headers['content-type']).toMatch(/^multipart\/form-data/);
    expect(relay.requests[1]?.body).toContain('hello');
  });

  it('запросы бота идут в текущий корень пула: failover и возврат', async () => {
    const primary = await startRelay();
    const backup = await startRelay();
    const { pool, bot } = setup([primary.root, backup.root]);

    primary.mode = 'bad-gateway';
    await pool.check();
    await bot.api.getMe();
    expect(pool.current()).toBe(backup.root);
    expect(backup.requests.at(-1)?.url).toBe(`/bot${BOT_TOKEN}/getMe`);

    primary.mode = 'ok';
    await pool.check();
    const before = primary.requests.length;
    await bot.api.getMe();
    expect(pool.current()).toBe(primary.root);
    expect(primary.requests.length).toBe(before + 1);
  });

  it('403 от ретранслятора: понятная ошибка без токена и внеочередная проверка пула', async () => {
    const relay = await startRelay();
    const { bot } = setup([relay.root]);
    relay.mode = 'forbidden';

    const error = await bot.api.getMe().catch((e: unknown) => e);

    expect(String(error)).toContain('403');
    expect(inspect(error, { depth: 10 })).not.toContain(BOT_TOKEN);
    // triggerCheck() отправил getMe health-check (GET) вслед за упавшим запросом (POST).
    await expect.poll(() => relay.requests.some((r) => r.method === 'GET')).toBe(true);
  });

  it('недоступный корень: в ошибке и её цепочке нет токена', async () => {
    const relay = await startRelay();
    await relay.close();
    const { bot } = setup([relay.root]);

    const error = await bot.api.getMe().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    const dump = inspect(error, { depth: 10 });
    expect(dump).toMatch(/ECONNREFUSED|fetch failed/);
    expect(dump).not.toContain(BOT_TOKEN);
  });

  it('таймаут grammY обрывает запрос на уровне сокета (мост полифилла AbortSignal)', async () => {
    const relay = await startRelay();
    const { bot } = setup([relay.root], { timeoutSeconds: 1 });
    relay.mode = 'hang';

    const error = await bot.api.getMe().catch((e: unknown) => e);

    // С sensitiveLogs: false причина лежит в HttpError.error, а не в message.
    expect((error as { error?: Error }).error?.message).toMatch(/timed out/);
    await expect.poll(() => relay.aborted, { timeout: 2000 }).toBe(1);
  });

  it('таймаут grammY обрывает сокет и когда зависло тело ответа (заголовки уже пришли)', async () => {
    const relay = await startRelay();
    const { bot } = setup([relay.root], { timeoutSeconds: 1 });
    relay.mode = 'stall-body';

    const error = await bot.api.getMe().catch((e: unknown) => e);

    expect((error as { error?: Error }).error?.message).toMatch(/timed out/);
    // Без моста на время чтения тела сокет висел бы до bodyTimeout undici (300 с).
    await expect.poll(() => relay.aborted, { timeout: 2000 }).toBe(1);
  });

  it('внешний abort (runner.stop) прерывает getUpdates посреди тела, не дожидаясь таймаута', async () => {
    const relay = await startRelay();
    const { bot } = setup([relay.root], { timeoutSeconds: 30 });
    relay.mode = 'stall-body';
    const controller = new AbortController();
    type GrammySignal = Parameters<typeof bot.api.getUpdates>[1];

    const started = Date.now();
    const pending = bot.api
      .getUpdates({ timeout: 25 }, controller.signal as unknown as GrammySignal)
      .catch((e: unknown) => e);
    await expect.poll(() => relay.requests.length).toBe(1);
    setTimeout(() => controller.abort(), 100);
    const error = await pending;

    expect(error).toBeInstanceOf(Error);
    expect(Date.now() - started).toBeLessThan(2000);
    await expect.poll(() => relay.aborted, { timeout: 2000 }).toBe(1);
  });

  it('fetchFile качает /file/bot<token>/… через текущий корень с секретом', async () => {
    const relay = await startRelay();
    const { transport } = setup([relay.root]);

    const response = await transport.fetchFile('photos/file_1.jpg');

    expect(await response.text()).toBe('JPEGDATA');
    expect(relay.requests[0]).toMatchObject({
      method: 'GET',
      url: `/file/bot${BOT_TOKEN}/photos/file_1.jpg`,
    });
    expect(relay.requests[0]?.headers[RELAY_KEY_HEADER]).toBe(RELAY_SECRET);
  });

  it('в api.telegram.org секрет ретранслятора не отправляется', async () => {
    const seen: Headers[] = [];
    const pool = createApiRootPool({ roots: ['https://api.telegram.org'], token: BOT_TOKEN });
    pools.push(pool);
    const transport = createBotApiTransport({
      token: BOT_TOKEN,
      pool,
      relaySecret: RELAY_SECRET,
      fetch: (async (_input: string | URL | Request, init?: RequestInit) => {
        seen.push(new Headers(init?.headers));
        return Response.json({ ok: true, result: { id: 1, is_bot: true, first_name: 'x' } });
      }) as typeof globalThis.fetch,
    });

    await new Api(BOT_TOKEN, transport.clientOptions).getMe();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.get(RELAY_KEY_HEADER)).toBeNull();
    expect(seen[0]?.get('content-type')).toBe('application/json');
  });
});

/**
 * Долгоживущий не-нативный сигнал (как у полифилла abort-controller) со счётчиком слушателей:
 * так видно, снимает ли транспорт свой мост.
 */
function foreignSignal() {
  const listeners = new Set<() => void>();
  return {
    aborted: false,
    addEventListener(_type: 'abort', listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: 'abort', listener: () => void) {
      listeners.delete(listener);
    },
    abort() {
      this.aborted = true;
      for (const listener of [...listeners]) listener();
    },
    listeners: () => listeners.size,
  };
}

describe('transport.fetch: мост abort-сигнала снимается, когда запрос завершён', () => {
  const asSignal = (signal: ReturnType<typeof foreignSignal>) => signal as unknown as AbortSignal;

  it('успех: слушатель живёт до конца тела и снимается после — на долгоживущем сигнале не копится', async () => {
    const relay = await startRelay();
    const { transport } = setup([relay.root]);
    const signal = foreignSignal();

    for (let i = 0; i < 5; i += 1) {
      const response = await transport.fetch(`${relay.root}/bot${BOT_TOKEN}/getMe`, {
        method: 'POST',
        signal: asSignal(signal),
      });
      // Тело ещё не прочитано: abort в этот момент должен дойти до сокета, мост нужен.
      expect(signal.listeners()).toBe(1);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(await response.json()).toMatchObject({
        ok: true,
        result: { username: 'tema_test_bot' },
      });
      expect(signal.listeners()).toBe(0);
    }
  });

  it('ошибка сети, ответ не от Bot API и отмена тела потребителем — слушатель снят', async () => {
    const relay = await startRelay();
    const { transport } = setup([relay.root]);
    const signal = foreignSignal();
    const call = () =>
      transport.fetch(`${relay.root}/bot${BOT_TOKEN}/getMe`, {
        method: 'POST',
        signal: asSignal(signal),
      });

    const cancelled = await call();
    await cancelled.body?.cancel();
    expect(signal.listeners()).toBe(0);

    relay.mode = 'bad-gateway';
    await expect(call()).rejects.toThrow('502');
    expect(signal.listeners()).toBe(0);

    await relay.close();
    await expect(call()).rejects.toBeInstanceOf(Error);
    expect(signal.listeners()).toBe(0);
  });

  it('abort долгоживущего сигнала посреди тела по-прежнему обрывает сокет, затем слушатель снят', async () => {
    const relay = await startRelay();
    const { transport } = setup([relay.root]);
    relay.mode = 'stall-body';
    const signal = foreignSignal();

    const response = await transport.fetch(`${relay.root}/bot${BOT_TOKEN}/getUpdates`, {
      method: 'POST',
      signal: asSignal(signal),
    });
    const reading = response.text().catch((e: unknown) => e);
    setTimeout(() => signal.abort(), 50);

    expect(await reading).toBeInstanceOf(Error);
    await expect.poll(() => relay.aborted, { timeout: 2000 }).toBe(1);
    expect(signal.listeners()).toBe(0);
  });
});
