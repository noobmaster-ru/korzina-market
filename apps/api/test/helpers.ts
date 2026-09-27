import { randomBytes, randomInt } from 'node:crypto';
import {
  accessStateSchema,
  defineRoute,
  errorResponseSchema,
  paymentRequiredResponseSchema,
  platformSchema,
  sessionErrorResponses,
} from '@tema/contracts';
import type { Database } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createImgproxySigner, type ImgproxyConfig } from '@tema/storage';
import { createTelegramAuth, type InitDataToSign, signInitData } from '@tema/telegram';
import { Redis } from 'iovalkey';
import { z } from 'zod';
import { type App, type AppDeps, buildApp, type RouteModule } from '../src/app.ts';
import { requireUser } from '../src/auth.ts';
import { createLogger, type Logger } from '../src/logger.ts';
import { closeValkey, createValkey, type Valkey } from '../src/valkey.ts';

// Токены тестовые: формат настоящий, значения выдуманные.
export const BOT_TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
export const OTHER_BOT_TOKEN = '7012345679:AAFxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';

export const TEST_VALKEY_URL = process.env.TEST_VALKEY_URL || 'redis://localhost:6379/1';

/** Dev-ключ и соль imgproxy (infra/imgproxy/dev.env, заведомо НЕсекретные). */
export const TEST_IMGPROXY: ImgproxyConfig = {
  key: '74656d612d6465762d696d6770726f78792d6b65792d4e4f542d534543524554',
  salt: '74656d612d6465762d696d6770726f78792d73616c742d4e4f542d534543524554',
  sourcePrefix: 'local:///',
};

export interface LogCapture {
  readonly logger: Logger;
  readonly lines: string[];
  text(): string;
}

/** Логгер уровня trace, который пишет в память: тесты проверяют, что попало в логи. */
export function createLogCapture(): LogCapture {
  const lines: string[] = [];
  const logger = createLogger({
    level: 'trace',
    destination: {
      write(chunk: string) {
        lines.push(chunk);
      },
    },
  });
  return { logger, lines, text: () => lines.join('') };
}

export interface TestValkey {
  /** Клиент с уникальным префиксом ключей прогона. */
  readonly client: Valkey;
  readonly prefix: string;
  /** Удаляет только ключи этого прогона и закрывает клиент. */
  cleanup(): Promise<void>;
}

export function createTestValkey(logger: Logger): TestValkey {
  const prefix = `tema-test:api:${randomBytes(6).toString('hex')}:`;
  const client = createValkey(TEST_VALKEY_URL, {
    logger,
    keyPrefix: prefix,
    connectionName: 'tema-api-test',
  });
  return {
    client,
    prefix,
    async cleanup() {
      // SCAN не добавляет keyPrefix к шаблону, а DEL добавил бы его второй раз —
      // поэтому чистим отдельным клиентом без префикса.
      const raw = new Redis(TEST_VALKEY_URL, { connectionName: 'tema-api-test-cleanup' });
      try {
        let cursor = '0';
        do {
          const [next, keys] = await raw.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 1000);
          if (keys.length > 0) await raw.del(...keys);
          cursor = next;
        } while (cursor !== '0');
      } finally {
        await closeValkey(raw);
        await closeValkey(client);
      }
    },
  };
}

// Маршруты только для тестов: на этапе 0 других маршрутов за Bearer-хуком нет.
export const whoamiRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/__test/whoami',
  auth: 'session',
  requiresAccess: false,
  schema: {
    response: {
      200: z.object({ user_id: z.uuid(), platform: platformSchema }),
      401: errorResponseSchema,
    },
  },
});

/** Платный маршрут: за хуком доступа (§6.2, правила paywall 1, 3, 5). */
export const paidRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/__test/paid',
  auth: 'session',
  requiresAccess: true,
  schema: {
    response: {
      200: z.object({ state: accessStateSchema, until: z.iso.datetime() }),
      ...sessionErrorResponses,
      402: paymentRequiredResponseSchema,
    },
  },
});

/** Сколько раз вызван обработчик платного маршрута: без доступа — ни разу. */
export const paidHandlerCalls = { count: 0 };

export const ipRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/__test/ip',
  auth: 'none',
  requiresAccess: false,
  schema: { response: { 200: z.object({ ip: z.string() }) } },
});

export const failingRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/__test/fail',
  auth: 'none',
  requiresAccess: false,
  schema: { response: { 200: z.object({}) } },
});

/** Секрет в тексте исключения: обработчик ошибок не должен отдать его клиенту. */
export const FAILURE_SECRET = 'boom-secret-detail';

export const testRoutes: RouteModule = (app, ctx) => {
  app.route({
    ...ctx.route(whoamiRoute),
    handler: async (request) => {
      const user = requireUser(request);
      return { user_id: user.id, platform: user.platform };
    },
  });
  app.route({
    ...ctx.route(paidRoute),
    handler: async (request) => {
      paidHandlerCalls.count += 1;
      const access = request.access;
      if (access?.until == null) throw new Error('хук доступа не заполнил request.access');
      return { state: access.state, until: access.until.toISOString() };
    },
  });
  app.route({ ...ctx.route(ipRoute), handler: async (request) => ({ ip: request.ip }) });
  app.route({
    ...ctx.route(failingRoute),
    handler: async () => {
      throw new Error(FAILURE_SECRET);
    },
  });
};

export interface TestContextOptions {
  readonly sessionTtlSeconds?: number;
  readonly initDataMaxAgeSeconds?: number;
  readonly trustProxy?: readonly string[];
  readonly deps?: Partial<AppDeps>;
}

export interface TestContext {
  readonly app: App;
  readonly db: Database;
  readonly testDb: TestDatabase;
  readonly valkey: TestValkey;
  readonly logs: LogCapture;
  close(): Promise<void>;
}

/** Приложение на одноразовой БД и изолированном префиксе Valkey. */
export async function createTestContext(options: TestContextOptions = {}): Promise<TestContext> {
  const logs = createLogCapture();
  const testDb = await createTestDatabase();
  const valkey = createTestValkey(logs.logger);
  const app = await buildApp(
    {
      db: testDb.db,
      valkey: valkey.client,
      platformAuth: createTelegramAuth({
        botToken: BOT_TOKEN,
        maxAgeSeconds: options.initDataMaxAgeSeconds ?? 3600,
      }),
      logger: logs.logger,
      imgproxy: createImgproxySigner(TEST_IMGPROXY),
      sessionTtlSeconds: options.sessionTtlSeconds ?? 600,
      trustProxy: options.trustProxy,
      ...options.deps,
    },
    { extraRoutes: [testRoutes] },
  );
  return {
    app,
    db: testDb.db,
    testDb,
    valkey,
    logs,
    async close() {
      await app.close();
      await valkey.cleanup();
      await testDb.destroy();
    },
  };
}

export type TelegramUser = NonNullable<InitDataToSign['user']> & { id: number };

/** Случайный пользователь Telegram: тесты в одном файле делят БД и не мешают друг другу. */
export function randomTelegramUser(overrides: Partial<TelegramUser> = {}): TelegramUser {
  const id = randomInt(1_000_000, 2 ** 40);
  return {
    id,
    first_name: 'Тест',
    last_name: `№${id}`,
    username: `user_${id}`,
    language_code: 'ru',
    allows_write_to_pm: true,
    ...overrides,
  };
}

export function signUser(
  user: TelegramUser,
  { token = BOT_TOKEN, authDate = new Date() }: { token?: string; authDate?: Date } = {},
): string {
  return signInitData({ user }, token, authDate);
}

/** Значение параметра `hash` initData — проверяем, что его нет в логах. */
export function initDataHash(initData: string): string {
  return new URLSearchParams(initData).get('hash') ?? '';
}
