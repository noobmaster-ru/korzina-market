// Прод-entry сидов каталога (этап 1.7, TEXTS.md): `node dist/seed.js` из образа api, разово на
// окружение после миграций — `deploy.sh compose run --rm --no-deps migrate node dist/seed.js`.
// seedCatalog идемпотентен: наполняет только пустые разделы (тариф, настройки, дерево и плитки,
// FAQ), поэтому повторный запуск ничего не дублирует. На каждом деплое не запускаем: если
// админ удалит весь FAQ, сид вернул бы исходный.
import { createDb, describeDbError, seedCatalog } from '@tema/db';
import { loadMigrateConfig, type MigrateConfig } from './config.ts';
import { createLogger } from './logger.ts';

let config: MigrateConfig;
try {
  config = loadMigrateConfig();
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel, name: 'seed' });
const db = createDb({
  connectionString: config.databaseUrl,
  maxConnections: 1,
  applicationName: 'tema-seed',
});

try {
  const result = await seedCatalog(db);
  logger.info({ result }, 'seed: готово (inserted — раздел наполнен, kept — уже был заполнен)');
} catch (err) {
  logger.error({ err, reason: describeDbError(err) }, 'seed: ошибка');
  process.exitCode = 1;
} finally {
  await db.destroy();
}
