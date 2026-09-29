import { readdir } from 'node:fs/promises';
import { inspect } from 'node:util';
import { type Kysely, sql } from 'kysely';
import { type Migration, type MigrationProvider, NO_MIGRATIONS } from 'kysely/migration';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/client.ts';
import { createMigrator, MigrationError, migrateToLatest } from '../src/migrate.ts';
import { migrations } from '../src/migrations/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';
import { closedPort } from './net.ts';

const migrationsDir = new URL('../src/migrations/', import.meta.url);

describe('реестр миграций', () => {
  it('совпадает с файлами папки src/migrations', async () => {
    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith('.ts') && file !== 'index.ts')
      .map((file) => file.slice(0, -'.ts'.length))
      .sort();
    expect(Object.keys(migrations).sort()).toEqual(files);
  });

  it('каждый ключ указывает на свой файл', async () => {
    for (const [name, migration] of Object.entries(migrations)) {
      const module = await import(new URL(`${name}.ts`, migrationsDir).href);
      expect(migration.up, name).toBe(module.up);
      expect(migration.down, name).toBe(module.down);
    }
  });

  it('имена в формате kysely-ctl: YYYYMMDDHHMMSS_snake_case, у всех есть down', () => {
    for (const [name, migration] of Object.entries(migrations)) {
      expect(name).toMatch(/^\d{14}_[a-z0-9_]+$/);
      expect(migration.down, name).toBeTypeOf('function');
    }
  });
});

describe('миграции на одноразовой БД', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase({ migrate: false });
  });

  afterAll(async () => {
    await testDb?.destroy();
  });

  async function userTables(): Promise<string[]> {
    const { rows } = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name NOT LIKE 'kysely_%'
      ORDER BY table_name
    `.execute(testDb.db);
    return rows.map((row) => row.table_name);
  }

  async function functionExists(name: string): Promise<boolean> {
    const { rows } = await sql<{ exists: boolean }>`
      SELECT exists(SELECT 1 FROM pg_proc WHERE proname = ${name}) AS exists
    `.execute(testDb.db);
    return rows[0]?.exists ?? false;
  }

  /** Функции, расширения и FTS-конфигурация, которые создают миграции (кроме таблиц). */
  async function schemaObjects(): Promise<string[]> {
    const { rows } = await sql<{ name: string }>`
      SELECT 'function:' || proname AS name FROM pg_proc
        WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
          AND proname IN (
            'set_updated_at', 'categories_check_tree', 'supplier_categories_check_root',
            'products_before_write', 'suppliers_sync_product_tsv', 'audit_log_append_only',
            'bump_catalog_version', 'tiles_check_target_root',
            'user_identities_queue_avatar_cleanup', 'append_only', 'legal_documents_hash'
          )
      UNION ALL
      SELECT 'extension:' || extname FROM pg_extension WHERE extname IN ('unaccent', 'pg_trgm')
      UNION ALL
      SELECT 'ts_config:' || cfgname FROM pg_ts_config WHERE cfgname = 'ru'
      ORDER BY 1
    `.execute(testDb.db);
    return rows.map((row) => row.name);
  }

  // Таблицы после всех миграций: этап 0 (users), этап 1.1 (каталог, настройки, админка),
  // этап 3.7 (очередь удаления прежних фото профиля), этап 4 (бот) и этап 5.1 (подписки и платежи).
  const ALL_TABLES = [
    'admin_users',
    'app_settings',
    'audit_log',
    'avatar_cleanup',
    'bot_assets',
    'bot_texts',
    'categories',
    'channel_invites',
    'consent_revocations',
    'consents',
    'contact_reveals',
    'faq_items',
    'favorite_products',
    'favorite_suppliers',
    'fx_rates',
    'legal_documents',
    'notifications_sent',
    'payment_methods',
    'payments',
    'plans',
    'product_images',
    'products',
    'refunds',
    'subscriptions',
    'supplier_categories',
    'supplier_contacts',
    'suppliers',
    'tiles',
    'user_identities',
    'users',
    'webhook_events',
  ];
  const ALL_OBJECTS = [
    'extension:pg_trgm',
    'extension:unaccent',
    'function:append_only',
    'function:audit_log_append_only',
    'function:bump_catalog_version',
    'function:categories_check_tree',
    'function:legal_documents_hash',
    'function:products_before_write',
    'function:set_updated_at',
    'function:supplier_categories_check_root',
    'function:suppliers_sync_product_tsv',
    'function:tiles_check_target_root',
    'function:user_identities_queue_avatar_cleanup',
    'ts_config:ru',
  ];

  it('up → down → up', async () => {
    const all = Object.keys(migrations).sort();

    const up = await migrateToLatest(testDb.db);
    expect(up.map((result) => result.migrationName)).toEqual(all);
    expect(await userTables()).toEqual(ALL_TABLES);
    expect(await functionExists('set_updated_at')).toBe(true);
    expect(await schemaObjects()).toEqual(ALL_OBJECTS);

    // Повторный запуск — no-op.
    expect(await migrateToLatest(testDb.db)).toEqual([]);

    const down = await createMigrator(testDb.db).migrateTo(NO_MIGRATIONS);
    expect(down.error).toBeUndefined();
    expect(down.results?.every((result) => result.status === 'Success')).toBe(true);
    expect(await userTables()).toEqual([]);
    expect(await functionExists('set_updated_at')).toBe(false);
    // down убирает всё, что создал up: функции, расширения, конфигурацию `ru`.
    expect(await schemaObjects()).toEqual([]);

    const again = await migrateToLatest(testDb.db);
    expect(again.map((result) => result.migrationName)).toEqual(all);
    expect(await userTables()).toEqual(ALL_TABLES);
    expect(await schemaObjects()).toEqual(ALL_OBJECTS);
  });

  it('каждая миграция откатывается отдельно: down последней и снова up', async () => {
    const migrator = createMigrator(testDb.db);
    const all = Object.keys(migrations).sort();
    // Убедимся, что всё применено (после предыдущего теста так и есть).
    await migrateToLatest(testDb.db);
    for (let i = all.length - 1; i > 0; i -= 1) {
      const step = await migrator.migrateDown();
      expect(step.error, all[i]).toBeUndefined();
      expect(step.results?.map((result) => result.migrationName)).toEqual([all[i]]);
    }
    expect(await userTables()).toEqual(['user_identities', 'users']);
    const rerun = await migrateToLatest(testDb.db);
    expect(rerun.map((result) => result.migrationName)).toEqual(all.slice(1));
  });
});

describe('migrateToLatest: каждая миграция в своей транзакции', () => {
  const createTable = (name: string): Migration => ({
    up: async (db: Kysely<unknown>) => {
      await db.schema.createTable(name).addColumn('id', 'integer').execute();
    },
    down: async (db: Kysely<unknown>) => {
      await db.schema.dropTable(name).execute();
    },
  });
  const provider = (list: Record<string, Migration>): MigrationProvider => ({
    getMigrations: async () => list,
  });

  async function tableExists(db: Kysely<unknown>, name: string): Promise<boolean> {
    const { rows } = await sql<{ name: string | null }>`
      SELECT to_regclass(${`public.${name}`})::text AS name
    `.execute(db);
    return rows[0]?.name != null;
  }

  async function executed(db: Kysely<unknown>): Promise<string[]> {
    const { rows } = await sql<{ name: string }>`
      SELECT name FROM kysely_migration ORDER BY name
    `.execute(db);
    return rows.map((row) => row.name);
  }

  it('ошибка откатывает только упавшую миграцию; повторный запуск продолжает с неё', async () => {
    await using testDb = await createTestDatabase({ migrate: false });
    const db = testDb.db as unknown as Kysely<unknown>;
    let broken = true;
    const list: Record<string, Migration> = {
      '001_ok': createTable('mig_a'),
      '002_fail': {
        up: async (trx: Kysely<unknown>) => {
          await trx.schema.createTable('mig_b').addColumn('id', 'integer').execute();
          if (broken) await sql`SELECT 1 / 0`.execute(trx);
        },
      },
      '003_after': createTable('mig_c'),
    };

    const error = await migrateToLatest(db, provider(list)).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MigrationError);
    const migrationError = error as MigrationError;
    expect(migrationError.failed).toBe('002_fail');
    expect(migrationError.applied).toEqual(['001_ok']);
    expect(String((migrationError.cause as Error).message)).toMatch(/division by zero/);
    // «Success» в результатах — правда: 001 закоммичена, 002 откачена целиком, 003 не начиналась.
    expect(await executed(db)).toEqual(['001_ok']);
    expect(await tableExists(db, 'mig_a')).toBe(true);
    expect(await tableExists(db, 'mig_b')).toBe(false);
    expect(await tableExists(db, 'mig_c')).toBe(false);

    broken = false;
    const rerun = await migrateToLatest(db, provider(list));
    expect(rerun.map((result) => result.migrationName)).toEqual(['002_fail', '003_after']);
    expect(await executed(db)).toEqual(['001_ok', '002_fail', '003_after']);
  });

  it('параллельные запуски применяют каждую миграцию ровно один раз', async () => {
    await using testDb = await createTestDatabase({ migrate: false });
    const list: Record<string, Migration> = {};
    for (let i = 1; i <= 5; i += 1) list[`00${i}_t`] = createTable(`mig_par_${i}`);
    // Отдельные пулы — как два процесса миграций при одновременном деплое.
    const [first, second] = [0, 1].map(() =>
      createDb({ connectionString: testDb.connectionString, maxConnections: 1 }),
    ) as [Kysely<unknown>, Kysely<unknown>];
    try {
      const [a, b] = await Promise.all([
        migrateToLatest(first, provider(list)),
        migrateToLatest(second, provider(list)),
      ]);
      const names = [...a, ...b].map((result) => result.migrationName).sort();
      expect(names).toEqual(Object.keys(list).sort());
      expect(await executed(first)).toEqual(Object.keys(list).sort());
    } finally {
      await Promise.all([first.destroy(), second.destroy()]);
    }
  });
});

describe('migrateToLatest: БД недоступна', () => {
  it('ошибка вне миграций: failed не задан, в reason ECONNREFUSED, пароля нет', async () => {
    // localhost: pg пробует ::1 и 127.0.0.1 и бросает AggregateError с пустым message.
    const password = 'unreachable-s3cret';
    const db = createDb({
      connectionString: `postgres://tema:${password}@localhost:${await closedPort()}/tema`,
      maxConnections: 1,
    });
    try {
      const error = await migrateToLatest(db).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(MigrationError);
      const migrationError = error as MigrationError;
      expect(migrationError.failed).toBeUndefined();
      expect(migrationError.applied).toEqual([]);
      expect(migrationError.message).not.toMatch(/откач/);
      expect(migrationError.reason).toMatch(/ECONNREFUSED (::1|127\.0\.0\.1):\d+/);
      expect(inspect(migrationError, { depth: 10 })).not.toContain(password);
    } finally {
      await db.destroy();
    }
  });
});

describe('createTestDatabase', () => {
  it('destroy удаляет БД и идемпотентен', async () => {
    const testDb = await createTestDatabase({ migrate: false });
    const probe = await createTestDatabase({ migrate: false });
    try {
      await testDb.destroy();
      await testDb.destroy();
      const { rows } = await sql<{ n: number }>`
        SELECT count(*)::int AS n FROM pg_database WHERE datname = ${testDb.name}
      `.execute(probe.db);
      expect(rows[0]?.n).toBe(0);
    } finally {
      await probe.destroy();
    }
  });
});
