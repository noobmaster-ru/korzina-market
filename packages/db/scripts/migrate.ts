import { createDb } from '../src/client.ts';
import { databaseUrlFromEnv } from '../src/env.ts';
import { describeDbError } from '../src/errors.ts';
import { MigrationError, migrateToLatest } from '../src/migrate.ts';

// `pnpm db:migrate` в dev: та же функция, что у прод-entry apps/api/src/migrate.ts (§13.3),
// поэтому поведение (каждая миграция — своя транзакция) в dev и в проде одинаковое.
// kysely-ctl `migrate latest` выполнил бы пачку одной транзакцией, поэтому его здесь нет.

const db = createDb({
  connectionString: databaseUrlFromEnv(),
  maxConnections: 1,
  applicationName: 'tema-migrate-dev',
});

try {
  const results = await migrateToLatest(db);
  for (const { migrationName } of results) console.log(`✓ ${migrationName}`);
  console.log(results.length === 0 ? 'Схема актуальна.' : `Применено миграций: ${results.length}.`);
} catch (error) {
  if (error instanceof MigrationError) {
    for (const name of error.applied) console.log(`✓ ${name}`);
    if (error.failed === undefined) {
      // Не «упала и откачена»: код миграций тут ни при чём. Объект ошибки не печатаем —
      // причина уже в reason (с AggregateError.errors и без паролей из DATABASE_URL).
      console.error('✗ Ошибка вне кода миграций (соединение, блокировка, служебные таблицы).');
      console.error(`  Причина: ${error.reason}`);
      if (error.applied.length > 0) console.error('  Применённые выше остаются.');
    } else {
      console.error(`✗ ${error.failed} — упала и откачена; применённые выше остаются.`);
      // Ошибка SQL целиком: detail, hint, position и стек нужны, чтобы починить миграцию.
      console.error(error.cause);
    }
  } else {
    console.error(`✗ ${describeDbError(error)}`);
  }
  process.exitCode = 1;
} finally {
  await db.destroy();
}
