import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createDb, type Database } from './client.ts';
import { testDatabaseUrlFromEnv } from './env.ts';
import { migrateToLatest } from './migrate.ts';

// Одноразовые БД для интеграционных тестов. turbo гоняет тесты пакетов параллельно
// (db, api, worker), vitest — файлы параллельно, поэтому у каждого набора своя БД
// с уникальным именем на сервере из TEST_DATABASE_URL. Роли нужно право CREATEDB.

export interface TestDatabase extends AsyncDisposable {
  readonly db: Database;
  /** Имя созданной БД. */
  readonly name: string;
  /** Строка подключения к ней — для приложений, которые создают свой клиент. */
  readonly connectionString: string;
  /** Закрывает пул и удаляет БД. Повторный вызов ничего не делает. */
  destroy(): Promise<void>;
}

export interface CreateTestDatabaseOptions {
  /** Прогнать миграции из реестра. По умолчанию true; false — пустая БД. */
  migrate?: boolean;
  /** Сервер и служебная БД для CREATE/DROP. По умолчанию TEST_DATABASE_URL. */
  serverUrl?: string;
}

const NAME_PREFIX = 'tema_t_';
// БД, брошенные упавшими прогонами (Ctrl+C в watch), удаляются следующими прогонами.
// Порог с большим запасом, чтобы не задеть чужой идущий прогон.
const STALE_AFTER_S = 6 * 60 * 60;

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function withServerClient<T>(
  serverUrl: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: serverUrl, application_name: 'tema-test' });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function dropStaleDatabases(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ datname: string }>(
    `SELECT datname FROM pg_database WHERE starts_with(datname, $1)`,
    [NAME_PREFIX],
  );
  const now = Math.floor(Date.now() / 1000);
  for (const { datname } of rows) {
    const createdAt = Number(datname.slice(NAME_PREFIX.length).split('_')[0]);
    if (!Number.isInteger(createdAt) || now - createdAt < STALE_AFTER_S) continue;
    // Гонка с соседним процессом, который удаляет ту же БД, не критична.
    await client
      .query(`DROP DATABASE IF EXISTS ${quoteIdent(datname)} WITH (FORCE)`)
      .catch(() => {});
  }
}

export async function createTestDatabase(
  options: CreateTestDatabaseOptions = {},
): Promise<TestDatabase> {
  const serverUrl = options.serverUrl ?? testDatabaseUrlFromEnv();
  const name = `${NAME_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(6).toString('hex')}`;

  await withServerClient(serverUrl, async (client) => {
    await dropStaleDatabases(client);
    await client.query(`CREATE DATABASE ${quoteIdent(name)}`);
  });

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const connectionString = url.toString();
  const db = createDb({ connectionString, maxConnections: 5, applicationName: 'tema-test' });

  let destroyed = false;
  const destroy = async (): Promise<void> => {
    if (destroyed) return;
    destroyed = true;
    await db.destroy();
    // FORCE: соединения, которые тест не закрыл (например, пул приложения), не мешают удалению.
    await withServerClient(serverUrl, (client) =>
      client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`),
    );
  };

  if (options.migrate ?? true) {
    try {
      await migrateToLatest(db);
    } catch (error) {
      await destroy();
      throw error;
    }
  }

  return { db, name, connectionString, destroy, [Symbol.asyncDispose]: destroy };
}
