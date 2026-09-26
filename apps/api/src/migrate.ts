// Прод-entry миграций (§13.3, шаг 1 деплоя): `node dist/migrate.js` из образа api,
// `docker compose run --rm --no-deps migrate` (infra/compose.prod.yaml, infra/deploy/deploy.sh). В dev `pnpm db:migrate` запускает
// packages/db/scripts/migrate.ts — ту же migrateToLatest по тому же реестру; kysely-ctl в dev
// нужен только для down/list/make/seed. Отклонение от буквы §13.3 («миграции kysely-ctl»):
// накат идёт не через `kysely migrate latest`, а через migrateToLatest — причины в
// packages/db/src/migrate.ts.
import { createDb, describeDbError, MigrationError, migrateToLatest } from '@tema/db';
import { loadMigrateConfig, type MigrateConfig } from './config.ts';
import { createLogger } from './logger.ts';

let config: MigrateConfig;
try {
  config = loadMigrateConfig();
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel, name: 'migrate' });
const db = createDb({
  connectionString: config.databaseUrl,
  maxConnections: 1,
  applicationName: 'tema-migrate',
});

// exitCode вместо exit(): pino успевает дописать лог, пул закрывается штатно.
// Каждая миграция — своя транзакция (packages/db/src/migrate.ts): применённые до ошибки
// остаются в схеме, откатывается только упавшая. Лог говорит об этом прямо, чтобы при
// неудачном деплое оператор не чинил схему руками. Ошибка вне миграций (нет соединения,
// блокировка, служебные таблицы — `failed === undefined`) пишется отдельным сообщением:
// ничего не «упало и откатилось», а настоящая причина — в `err.reason` (сериализатор pino
// не показывает `errors` у AggregateError внутри cause, а pg для localhost бросает именно её).
try {
  const results = await migrateToLatest(db);
  for (const { migrationName } of results) {
    logger.info({ migration: migrationName }, 'migrate: миграция применена');
  }
  logger.info({ applied: results.length }, 'migrate: схема актуальна');
} catch (err) {
  if (err instanceof MigrationError) {
    for (const migration of err.applied) {
      logger.info({ migration }, 'migrate: миграция применена');
    }
    if (err.failed === undefined) {
      logger.error(
        { err, applied: err.applied },
        'migrate: ошибка вне кода миграций (соединение, блокировка, служебные таблицы); применённые выше остаются, повторный запуск продолжит с первой неприменённой',
      );
    } else {
      logger.error(
        { err, failed: err.failed, applied: err.applied },
        'migrate: миграция упала и откачена; применённые до неё остаются, повторный запуск продолжит с упавшей',
      );
    }
  } else {
    logger.error({ err, reason: describeDbError(err) }, 'migrate: ошибка');
  }
  process.exitCode = 1;
} finally {
  await db.destroy();
}
