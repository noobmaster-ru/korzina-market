// Read-only preflight перед миграциями/перезапуском: node dist/service-check.js.
import { createDb } from '@tema/db';
import { createApiRootPool, createBotApiTransport, parseApiRoots } from '@tema/telegram';
import { Api } from 'grammy';
import { Redis } from 'iovalkey';
import { sql } from 'kysely';
import { assertBotIdentity, assertSameDataSources, serviceEndpoints } from './managed-services.ts';

async function main() {
  const environment = process.env.DEPLOY_ENV ?? '';
  const { databaseUrl, valkeyUrl } = serviceEndpoints(
    environment,
    process.env.DATABASE_URL ?? '',
    process.env.VALKEY_URL ?? '',
  );
  if (process.argv.includes('--previous-stdin')) {
    let input = '';
    for await (const chunk of process.stdin) input += String(chunk);
    if (input.length > 1_000_000) throw new Error('Слишком большой список контейнеров');
    const containers: unknown[] = input.trim()
      ? input
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [];
    if (
      !containers.every(
        (entries): entries is string[] =>
          Array.isArray(entries) && entries.every((entry: unknown) => typeof entry === 'string'),
      )
    ) {
      throw new Error('Некорректное окружение контейнеров');
    }
    assertSameDataSources(databaseUrl, valkeyUrl, containers);
  }
  const db = createDb({
    connectionString: databaseUrl,
    maxConnections: 1,
    applicationName: 'korzina-preflight',
    statementTimeoutMs: 5000,
    onPoolError: () => {},
  });
  const redis = new Redis(valkeyUrl, {
    lazyConnect: true,
    connectTimeout: 5000,
    commandTimeout: 5000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  redis.on('error', () => {});
  try {
    const token = process.env.BOT_TOKEN ?? '';
    const pool = createApiRootPool({
      roots: parseApiRoots(process.env.TG_API_ROOTS ?? ''),
      token,
      relaySecret: process.env.TG_RELAY_SECRET,
    });
    const transport = createBotApiTransport({
      token,
      pool,
      relaySecret: process.env.TG_RELAY_SECRET,
      timeoutSeconds: 10,
    });
    const me = await new Api(token, transport.clientOptions).getMe();
    assertBotIdentity(environment, me.username);
    const {
      rows: [pg],
    } = await sql<{ version: string; tls: boolean; can_create: boolean; extensions: number }>`
      SELECT current_setting('server_version_num') AS version,
        (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls,
        has_database_privilege(current_database(), 'CREATE') AS can_create,
        (SELECT count(*)::int FROM pg_available_extensions WHERE name IN ('unaccent', 'pg_trgm')) AS extensions
    `.execute(db);
    if (!pg || Number(pg.version) < 180000 || !pg.tls || !pg.can_create || pg.extensions !== 2) {
      throw new Error('PostgreSQL: нужны версия 18+, TLS, CREATE и расширения unaccent/pg_trgm');
    }
    if (process.env.REQUIRE_EXISTING_CATALOG === 'true') {
      const {
        rows: [catalog],
      } = await sql<{
        present: boolean;
      }>`SELECT to_regclass('public.products') IS NOT NULL AS present`.execute(db);
      if (!catalog?.present) throw new Error('Каталог stage не восстановлен');
      const {
        rows: [count],
      } = await sql<{ count: number }>`SELECT count(*)::int AS count FROM products`.execute(db);
      if (!count || count.count === 0)
        throw new Error('Каталог stage пуст: перенос данных не подтверждён');
    }
    await redis.connect();
    if ((await redis.ping()) !== 'PONG') throw new Error('Valkey не отвечает PONG');
    // Проверяем чтение конфигурации, без SET/DEL/FLUSH и запуска pg-boss.
    const info = await redis.info('server');
    console.log(
      JSON.stringify({
        environment,
        botUsername: me.username,
        postgres: 'ok',
        postgresTls: true,
        valkey: 'ok',
        valkeyTls: new URL(valkeyUrl).protocol === 'rediss:',
        valkeyVersion:
          info.match(/^valkey_version:([^\r\n]+)/m)?.[1] ??
          info.match(/^redis_version:([^\r\n]+)/m)?.[1] ??
          'unknown',
      }),
    );
  } finally {
    redis.disconnect();
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  // Ошибки драйвера могут содержать адреса/URL. Пишем только код, без stack/message.
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : 'PREFLIGHT_FAILED';
  console.error(
    `Managed preflight: ${code}. Проверьте доступ, TLS, перенос данных и infra/deploy/MANAGED.md.`,
  );
  process.exitCode = 1;
});
