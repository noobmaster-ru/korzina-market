import { ADMIN_SESSION_COOKIE, type AdminRoleName } from '@tema/contracts';
import type { ImagesProcessJob } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createImgproxySigner, type S3Config } from '@tema/storage';
import { createS3Client } from '@tema/storage/s3';
import { createTelegramAuth } from '@tema/telegram';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { sql } from 'kysely';
import { upsertAdminAccount } from '../../src/admin/admins.ts';
import { type AdminConfig, loadAdminConfig } from '../../src/admin/config.ts';
import { createAdminRoutes } from '../../src/admin/routes.ts';
import { totpCode } from '../../src/admin/totp.ts';
import { type App, buildApp } from '../../src/app.ts';
import {
  createCatalogWriter,
  type PgBossSender,
  pgBossCatalogJobs,
} from '../../src/catalog/writer.ts';
import { pgBossJobs } from '../../src/jobs.ts';
import {
  BOT_TOKEN,
  createLogCapture,
  createTestValkey,
  type LogCapture,
  TEST_IMGPROXY,
  type TestValkey,
} from '../helpers.ts';

// Admin API на одноразовой БД и своём префиксе Valkey (правило тестов этапа 1). pg-boss в
// apps/api не установлен: задачи `images.process` пишет заглушка PgBossSender в таблицу
// test_jobs ТЕМ ЖЕ исполнителем SQL, что получил бы pg-boss (как в test/writer.test.ts).

export const ADMIN_ORIGIN = 'https://admin.example.test';
export const ADMIN_HOST = 'admin.example.test';
/** Пароль тестовых админов: формат настоящий, значение выдуманное. */
export const ADMIN_PASSWORD = 'correct horse battery staple';

export interface TestClock {
  now: Date;
  /** Сдвиг часов API вперёд, по умолчанию на шаг TOTP. */
  advance(seconds?: number): void;
}

export interface TestAdmin {
  readonly id: string;
  readonly email: string;
  readonly role: AdminRoleName;
  readonly totpSecret: string;
}

export interface AdminTestContext {
  readonly app: App;
  readonly testDb: TestDatabase;
  readonly db: TestDatabase['db'];
  readonly valkey: TestValkey;
  readonly logs: LogCapture;
  readonly clock: TestClock;
  readonly config: AdminConfig;
  createAdmin(role: AdminRoleName, email?: string): Promise<TestAdmin>;
  /** Вход через API; возвращает значение cookie `Cookie: tema_admin=…`. */
  login(admin: TestAdmin, options?: { readonly remoteAddress?: string }): Promise<string>;
  /** Запрос к admin API: Origin и Host админки, cookie сессии, если передана. */
  request(
    method: NonNullable<InjectOptions['method']>,
    url: string,
    options?: {
      readonly cookie?: string;
      readonly body?: unknown;
      readonly headers?: Record<string, string>;
      readonly remoteAddress?: string;
    },
  ): Promise<LightMyRequestResponse>;
  jobs(): Promise<ImagesProcessJob[]>;
  /** Данные задач, поставленных в очередь `name`, по порядку. */
  queued(name: string): Promise<unknown[]>;
  catalogVersion(): Promise<number>;
  close(): Promise<void>;
}

export interface AdminTestContextOptions {
  /** Переменные ADMIN_* поверх тестовых значений. */
  readonly env?: Readonly<Record<string, string>>;
  /** S3 для подписи загрузок (fake-S3); без него `uploads/sign` отвечает 500. */
  readonly s3?: S3Config;
  readonly trustProxy?: readonly string[];
}

let emailSeq = 0;

export async function createAdminTestContext(
  options: AdminTestContextOptions = {},
): Promise<AdminTestContext> {
  const logs = createLogCapture();
  const testDb = await createTestDatabase();
  const valkey = createTestValkey(logs.logger);
  await sql`CREATE TABLE test_jobs (id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL)`.execute(
    testDb.db,
  );
  const fakeBoss: PgBossSender = {
    async send(name, data, sendOptions) {
      const { rows } = await sendOptions.db.executeSql(
        'INSERT INTO test_jobs (name, data) VALUES ($1, $2::jsonb) RETURNING id::text',
        [name, JSON.stringify(data)],
      );
      return (rows[0] as { id: string }).id;
    },
  };

  const clockState = { now: new Date('2026-09-27T09:00:00.000Z') };
  const clock: TestClock = {
    get now() {
      return clockState.now;
    },
    set now(value: Date) {
      clockState.now = value;
    },
    advance(seconds = 30) {
      clockState.now = new Date(clockState.now.getTime() + seconds * 1000);
    },
  };

  const config: AdminConfig = {
    ...loadAdminConfig({
      ADMIN_ORIGINS: ADMIN_ORIGIN,
      // Тесты входа идут с одного адреса: лимит по IP проверяется отдельным контекстом.
      ADMIN_LOGIN_MAX_ATTEMPTS_IP: '10000',
      ADMIN_LOGIN_MAX_ATTEMPTS_EMAIL: '3',
      ...options.env,
    }),
    s3: options.s3 ?? null,
  };
  const writer = createCatalogWriter({ db: testDb.db, jobs: pgBossCatalogJobs(fakeBoss) });
  const app = await buildApp(
    {
      db: testDb.db,
      valkey: valkey.client,
      platformAuth: createTelegramAuth({ botToken: BOT_TOKEN, maxAgeSeconds: 3600 }),
      logger: logs.logger,
      imgproxy: createImgproxySigner(TEST_IMGPROXY),
      sessionTtlSeconds: 600,
      trustProxy: options.trustProxy,
      now: () => clockState.now,
    },
    {
      extraRoutes: [
        createAdminRoutes({
          writer,
          jobs: pgBossJobs(fakeBoss),
          uploads: config.s3 === null ? null : createS3Client(config.s3),
          config,
        }),
      ],
    },
  );

  const ctx: AdminContextImpl = {
    app,
    testDb,
    db: testDb.db,
    valkey,
    logs,
    clock,
    config,

    async createAdmin(role, email) {
      emailSeq++;
      const account = await upsertAdminAccount(
        testDb.db,
        { email: email ?? `${role}-${emailSeq}@example.ru`, role, password: ADMIN_PASSWORD },
        { totpKey: config.totpKey, issuer: 'tema test' },
      );
      return { id: account.id, email: account.email, role, totpSecret: account.totpSecret };
    },

    async login(admin, loginOptions = {}) {
      // Каждый вход — новый шаг TOTP: код уже принятого шага повторно не принимается.
      clock.advance();
      const response = await ctx.request('POST', '/api/admin/v1/auth/login', {
        body: {
          email: admin.email,
          password: ADMIN_PASSWORD,
          totp: totpCode(admin.totpSecret, clock.now),
        },
        ...(loginOptions.remoteAddress ? { remoteAddress: loginOptions.remoteAddress } : {}),
      });
      if (response.statusCode !== 200) {
        throw new Error(`вход не удался: ${response.statusCode} ${response.body}`);
      }
      return sessionCookieOf(response);
    },

    async request(method, url, requestOptions = {}) {
      const headers: Record<string, string> = {
        host: ADMIN_HOST,
        origin: ADMIN_ORIGIN,
        ...requestOptions.headers,
      };
      if (requestOptions.cookie !== undefined) headers.cookie = requestOptions.cookie;
      return app.inject({
        method,
        url,
        headers,
        ...(requestOptions.body === undefined ? {} : { payload: requestOptions.body as object }),
        ...(requestOptions.remoteAddress ? { remoteAddress: requestOptions.remoteAddress } : {}),
      });
    },

    async queued(name) {
      const { rows } = await sql<{
        data: unknown;
      }>`SELECT data FROM test_jobs WHERE name = ${name} ORDER BY id`.execute(testDb.db);
      return rows.map((row) => row.data);
    },

    async jobs() {
      const { rows } = await sql<{
        data: ImagesProcessJob;
      }>`SELECT data FROM test_jobs WHERE name = 'images.process' ORDER BY id`.execute(testDb.db);
      return rows.map((row) => row.data);
    },

    async catalogVersion() {
      const row = await testDb.db
        .selectFrom('app_settings')
        .select('catalog_version')
        .executeTakeFirstOrThrow();
      return row.catalog_version;
    },

    async close() {
      await app.close();
      await valkey.cleanup();
      await testDb.destroy();
    },
  };
  return ctx;
}

type AdminContextImpl = AdminTestContext;

/** `tema_admin=<токен>` из Set-Cookie ответа входа. */
export function sessionCookieOf(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header === undefined ? [] : [header];
  const cookie = cookies.find((value) => value.startsWith(`${ADMIN_SESSION_COOKIE}=`));
  if (cookie === undefined) throw new Error('нет cookie сессии админки');
  return cookie.split(';')[0] ?? '';
}

/** Записи журнала по сущности (в порядке записи). */
export async function auditOf(
  db: TestDatabase['db'],
  where: { readonly entity: string; readonly entityId?: string | null },
) {
  return db
    .selectFrom('audit_log')
    .selectAll()
    .where('entity', '=', where.entity)
    .$if(where.entityId !== undefined, (qb) =>
      where.entityId === null
        ? qb.where('entity_id', 'is', null)
        : qb.where('entity_id', '=', where.entityId ?? ''),
    )
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

/** JSON тела ответа. */
export function json<T = Record<string, unknown>>(response: LightMyRequestResponse): T {
  return response.json() as T;
}
