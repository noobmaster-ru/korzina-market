import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RELAY_KEY_HEADER } from '@tema/telegram';
import { afterEach, describe, expect, it } from 'vitest';
import { type RunningBot, StartupError, startBot } from '../src/app.ts';
import { ALLOWED_UPDATES } from '../src/bot.ts';
import type { BotConfig } from '../src/config.ts';
import {
  BOT_TOKEN,
  closeAllServers,
  type FakeBotApi,
  memoryLogger,
  RELAY_SECRET,
  type RecordingActions,
  recordingActions,
  startFakeBotApi,
  textUpdate,
} from './helpers.ts';

const running: RunningBot[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((bot) => bot.stop()));
  await closeAllServers();
});

function configFor(roots: string[], token = BOT_TOKEN, healthFile?: string): BotConfig {
  return {
    nodeEnv: 'test',
    logLevel: 'debug',
    botToken: token,
    apiRoots: roots,
    relaySecret: RELAY_SECRET,
    databaseUrl: 'postgres://unused@127.0.0.1/tema',
    valkeyUrl: 'redis://127.0.0.1:6379/0',
    channelId: undefined,
    healthFile,
  };
}

const tuning = {
  pollRetryIntervalMs: 20,
  longPollTimeoutS: 1,
  healthTimeoutMs: 500,
  shutdownTimeoutMs: 2_000,
  healthFileIntervalMs: 50,
};

async function start(
  api: FakeBotApi | string[],
  log = memoryLogger(),
  extra: { healthFile?: string; shutdownTimeoutMs?: number; actions?: RecordingActions } = {},
) {
  const roots = Array.isArray(api) ? api : [api.root];
  const actions = extra.actions ?? recordingActions();
  const bot = await startBot({
    config: configFor(roots, BOT_TOKEN, extra.healthFile),
    logger: log.logger,
    actions,
    tuning: {
      ...tuning,
      ...(extra.shutdownTimeoutMs === undefined
        ? {}
        : { shutdownTimeoutMs: extra.shutdownTimeoutMs }),
    },
  });
  running.push(bot);
  return { bot, log, actions };
}

const mtime = (path: string): Promise<number | null> =>
  stat(path).then(
    (s) => s.mtimeMs,
    () => null,
  );

/** Порт, на котором сейчас никто не слушает. */
async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** Корень, на котором гарантированно никто не слушает. */
async function deadRoot(): Promise<string> {
  return `http://127.0.0.1:${await freePort()}`;
}

describe('startBot: long polling через пул корней (фейковый Bot API на 127.0.0.1)', () => {
  it('обрабатывает /start, шлёт allowed_updates и секрет ретранслятора, подтверждает offset при остановке', async () => {
    const api = await startFakeBotApi();
    const first = textUpdate('/start', 42);
    api.push(first);
    const { bot, log, actions } = await start(api);

    await expect.poll(() => actions.starts.length).toBe(1);
    const second = textUpdate('/start', 43);
    api.push(second);
    await expect.poll(() => actions.starts.length).toBe(2);

    // Сообщения бот не шлёт сам — ставит их в outbox (§7.3): Bot API видит только polling.
    expect(actions.starts.map((profile) => profile.externalId)).toEqual([42, 43]);
    expect(api.callsOf('sendMessage')).toEqual([]);
    const poll = api.callsOf('getUpdates')[0];
    expect(poll?.body).toMatchObject({ timeout: 1, allowed_updates: [...ALLOWED_UPDATES] });
    // Все запросы, включая health-check (GET getMe), несут X-Relay-Key.
    expect(api.calls.every((call) => call.headers[RELAY_KEY_HEADER] === RELAY_SECRET)).toBe(true);
    expect(api.calls.some((call) => call.method === 'getMe' && call.httpMethod === 'GET')).toBe(
      true,
    );

    await bot.stop();

    const confirm = api.callsOf('getUpdates').at(-1);
    expect(confirm?.body).toMatchObject({ offset: second.update_id + 1, limit: 1, timeout: 0 });
    expect(api.pending()).toEqual([]);
    await expect(bot.done).resolves.toBeUndefined();

    const records = log.records();
    expect(records).toContainEqual(
      expect.objectContaining({ msg: 'bot: getMe ok', username: 'tema_test_bot' }),
    );
    expect(log.text()).not.toContain(BOT_TOKEN);
  });

  it('снимает webhook до первого getUpdates, иначе getUpdates отвечал бы 409', async () => {
    const api = await startFakeBotApi();
    api.webhookUrl = `https://old.example.ru/hook/${BOT_TOKEN}`;
    const { log } = await start(api);

    await expect.poll(() => api.callsOf('getUpdates').length).toBeGreaterThan(0);
    expect(api.callsOf('deleteWebhook')).toHaveLength(1);
    expect(api.callsOf('deleteWebhook')[0]?.body).toEqual({ drop_pending_updates: false });
    const methods = api.calls.filter((call) => call.httpMethod === 'POST').map((c) => c.method);
    expect(methods.indexOf('deleteWebhook')).toBeLessThan(methods.indexOf('getUpdates'));
    expect(log.text()).not.toContain('old.example.ru');
  });

  it('основной корень мёртв — работает через запасной', async () => {
    const primary = await deadRoot();
    const backup = await startFakeBotApi();
    backup.push(textUpdate('/start', 42));
    const { bot, actions } = await start([primary, backup.root]);

    expect(bot.pool.current()).toBe(backup.root);
    await expect.poll(() => actions.starts.length).toBe(1);
    expect(backup.callsOf('getUpdates').length).toBeGreaterThan(0);
  });

  it('ни один корень не жив на старте — бот не падает: runner и пульс работают, корень ожил — отвечает', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tema-bot-health-'));
    const path = join(dir, 'health');
    try {
      const port = await freePort();
      const root = `http://127.0.0.1:${port}`;
      const log = memoryLogger();
      const actions = recordingActions();
      const bot = await startBot({
        config: configFor([root], BOT_TOKEN, path),
        logger: log.logger,
        actions,
        tuning,
      });
      running.push(bot);

      // Корень мёртв: процесс жив, runner повторяет getMe, пульс для HEALTHCHECK пишется.
      expect(bot.pool.status().every((status) => status.healthy === false)).toBe(true);
      expect(log.text()).toContain('all_down');
      expect(log.records()).toContainEqual(
        expect.objectContaining({
          level: 40,
          msg: expect.stringContaining('ни один корень Bot API не отвечает'),
        }),
      );
      await expect.poll(() => mtime(path)).not.toBeNull();
      const first = await mtime(path);
      await expect.poll(() => mtime(path)).toBeGreaterThan(first as number);

      // Ретранслятор ожил на том же адресе: getMe, снятие webhook, затем обычная работа.
      const api = await startFakeBotApi(BOT_TOKEN, port);
      api.webhookUrl = 'https://old.example.ru/hook';
      api.push(textUpdate('/start', 42));
      await expect.poll(() => actions.starts.length, { timeout: 5_000 }).toBe(1);
      expect(api.callsOf('deleteWebhook')).toHaveLength(1);
      expect(log.records()).toContainEqual(
        expect.objectContaining({ msg: 'bot: getMe ok', username: 'tema_test_bot', root }),
      );

      // Серия неудачных getMe — одно предупреждение, а не по записи на каждый повтор.
      const warnings = log
        .records()
        .filter((r) => typeof r.msg === 'string' && r.msg.startsWith('bot: getMe/снятие webhook'));
      expect(warnings).toHaveLength(1);
      expect(log.text()).not.toContain(BOT_TOKEN);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('stop() во время ожидания корня завершается быстро и штатно', async () => {
    const { bot } = await start([await deadRoot()]);
    const started = Date.now();
    await bot.stop();
    expect(Date.now() - started).toBeLessThan(1_000);
    await expect(bot.done).resolves.toBeUndefined();
  });

  it('корень ожил, но токен отклонён (401 на getMe) — done отклоняется, процессу пора выходить', async () => {
    const port = await freePort();
    const { bot } = await start([`http://127.0.0.1:${port}`]);
    await startFakeBotApi('7000000000:AAotherTokenForTheFakeServer000000000', port);

    await expect(bot.done).rejects.toMatchObject({ error_code: 401, method: 'getMe' });
  });

  it('неверный токен (401 на health-check) — отдельная понятная ошибка', async () => {
    const api = await startFakeBotApi('7000000000:AAotherTokenForTheFakeServer000000000');
    const error = await startBot({
      config: configFor([api.root]),
      logger: memoryLogger().logger,
      actions: recordingActions(),
      tuning,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(StartupError);
    expect((error as Error).message).toContain('BOT_TOKEN отклонён Telegram (401)');
    expect((error as Error).message).not.toContain(BOT_TOKEN);
  });

  it('409 на getUpdates (второй экземпляр) — done отклоняется, процессу пора выходить', async () => {
    const api = await startFakeBotApi();
    api.override('getUpdates', {
      status: 409,
      body: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates' },
    });
    const { bot, log } = await start(api);

    await expect(bot.done).rejects.toMatchObject({ error_code: 409 });
    expect(log.records()).toContainEqual(
      expect.objectContaining({
        msg: 'getUpdates: ошибка, runner повторит запрос',
        error_code: 409,
      }),
    );
  });

  it('ошибка обработчика не роняет polling: bot.catch логирует её без токена', async () => {
    const api = await startFakeBotApi();
    const actions = recordingActions();
    actions.failNextStart(new Error(`БД недоступна: postgres://…/bot${BOT_TOKEN}`));
    api.push(textUpdate('/start', 42));
    const { log } = await start(api, memoryLogger(), { actions });

    await expect
      .poll(() => log.records().find((r) => r.msg === 'bot: ошибка при обработке апдейта'))
      .toMatchObject({ err: { message: expect.stringContaining('БД недоступна') } });

    api.push(textUpdate('/start', 43));
    await expect.poll(() => actions.starts.length).toBe(1);
    expect(log.text()).not.toContain(BOT_TOKEN);
  });

  it('серия сетевых ошибок getUpdates: один warn на серию и info на восстановление', async () => {
    const api = await startFakeBotApi();
    // Так отвечает Caddy ретранслятора, когда Telegram недоступен: не JSON.
    api.override('getUpdates', { status: 502, body: '<html>502</html>', contentType: 'text/html' });
    const { log } = await start(api);

    await expect.poll(() => api.callsOf('getUpdates').length).toBeGreaterThanOrEqual(3);
    api.override('getUpdates', null);
    await expect
      .poll(() => log.records().some((r) => r.msg === 'getUpdates: восстановлен'))
      .toBe(true);

    const warnings = log
      .records()
      .filter((r) => r.msg === 'getUpdates: ошибка, runner повторит запрос');
    expect(warnings).toHaveLength(1);
    expect(log.text()).not.toContain(BOT_TOKEN);
  });
});

describe('startBot: остановка укладывается в SHUTDOWN_TIMEOUT_MS', () => {
  it('зависшее тело ответа getUpdates не держит stop(): транспорт обрывает сокет', async () => {
    const api = await startFakeBotApi();
    // Заголовки 200 пришли, тело оборвано посреди JSON — типичный обрыв ТСПУ.
    api.override('getUpdates', { status: 200, body: { ok: true, result: [] }, stallBody: true });
    const { bot, log } = await start(api, memoryLogger(), { shutdownTimeoutMs: 5_000 });
    await expect.poll(() => api.callsOf('getUpdates').length).toBe(1);

    const started = Date.now();
    await bot.stop();

    // Без обрыва сокета stop() ждал бы таймаута запроса (API_TIMEOUT_S = 60 с), а с одним
    // только дедлайном — все 5 с. Остановка runner должна быть почти мгновенной.
    expect(Date.now() - started).toBeLessThan(1_000);
    await expect.poll(() => api.abortedStalls).toBe(1);
    await expect(bot.done).resolves.toBeUndefined();
    expect(log.text()).not.toContain('runner не остановился');
  });

  it('429 с большим retry_after: stop() не ждёт сна runner и выходит к дедлайну', async () => {
    const api = await startFakeBotApi();
    api.override('getUpdates', {
      status: 429,
      body: {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests: retry after 20',
        parameters: { retry_after: 20 },
      },
    });
    const { bot, log } = await start(api, memoryLogger(), { shutdownTimeoutMs: 500 });
    // Runner получил 429 и уснул на retry_after (этот сон не прерывается).
    await expect.poll(() => api.callsOf('getUpdates').length).toBe(1);
    await expect.poll(() => log.records().some((r) => r.error_code === 429)).toBe(true);

    const started = Date.now();
    await bot.stop();

    expect(Date.now() - started).toBeLessThan(1_500);
    expect(log.records()).toContainEqual(
      expect.objectContaining({
        msg: 'bot: runner не остановился к дедлайну, offset не подтверждаю',
      }),
    );
    // Подтверждение offset после дедлайна не отправлялось.
    expect(api.callsOf('getUpdates')).toHaveLength(1);
  });
});

describe('startBot: файл-пульс healthcheck (HEALTH_FILE)', () => {
  let dir: string;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function healthPath(): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), 'tema-bot-health-'));
    return join(dir, 'health');
  }

  it('пока runner работает — файл обновляется, после stop() — нет', async () => {
    const path = await healthPath();
    const api = await startFakeBotApi();
    const { bot } = await start(api, memoryLogger(), { healthFile: path });

    await expect.poll(() => mtime(path)).not.toBeNull();
    const first = await mtime(path);
    await expect.poll(() => mtime(path)).toBeGreaterThan(first as number);

    await bot.stop();
    const afterStop = await mtime(path);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await mtime(path)).toBe(afterStop);
  });

  it('ретранслятор недоступен, runner повторяет getUpdates — файл всё равно обновляется', async () => {
    const path = await healthPath();
    const api = await startFakeBotApi();
    const { bot } = await start(api, memoryLogger(), { healthFile: path });
    await expect.poll(() => mtime(path)).not.toBeNull();

    // Единственный корень умер: пул видит all_down, runner повторяет getUpdates. Рестарт
    // контейнера тут не поможет, поэтому Docker не должен считать бота больным.
    await api.close();
    await expect
      .poll(() => bot.pool.status().every((status) => status.healthy === false))
      .toBe(true);
    const during = await mtime(path);
    await expect.poll(() => mtime(path)).toBeGreaterThan(during as number);
  });

  it('runner упал (409) — файл перестаёт обновляться', async () => {
    const path = await healthPath();
    const api = await startFakeBotApi();
    api.override('getUpdates', {
      status: 409,
      body: { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates' },
    });
    const { bot } = await start(api, memoryLogger(), { healthFile: path });

    await expect(bot.done).rejects.toMatchObject({ error_code: 409 });
    // Запись, начатая до падения, может завершиться чуть позже — отсчёт после неё.
    await new Promise((resolve) => setTimeout(resolve, 60));
    const afterCrash = await mtime(path);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await mtime(path)).toBe(afterCrash);
  });

  it('HEALTH_FILE не задан — ничего не пишет', async () => {
    const path = await healthPath();
    const api = await startFakeBotApi();
    await start(api);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await mtime(path)).toBeNull();
  });
});
