import { fileURLToPath } from 'node:url';
import { defineConfig, getKnexTimestampPrefix } from 'kysely-ctl';
import { createDb } from './src/client.ts';
import { databaseUrlFromEnv, loadEnvFileIfExists } from './src/env.ts';
import { migrationProvider } from './src/migrate.ts';

// Конфиг kysely-ctl для dev: migrate down/list/make, seed run. Накат (`pnpm db:migrate`) и прод
// идут через migrateToLatest из src/migrate.ts (§13.3): каждая миграция в своей транзакции.
// `kysely migrate latest` выполнил бы всю пачку одной транзакцией — его не используем.

// kysely-ctl сам читает только .env рядом с конфигом; общий .env лежит в корне монорепо.
// Переменные окружения процесса важнее файла, без файла — дефолты dev (src/env.ts).
loadEnvFileIfExists(fileURLToPath(new URL('../../.env', import.meta.url)));

export default defineConfig({
  kysely: () =>
    createDb({
      connectionString: databaseUrlFromEnv(),
      maxConnections: 1,
      applicationName: 'tema-ctl',
    }),
  migrations: {
    // Запуск — по реестру src/migrations/index.ts, как в проде: без него kysely-ctl
    // импортировал бы и сам index.ts как «миграцию».
    provider: migrationProvider,
    getMigrationPrefix: getKnexTimestampPrefix,
    // Папка нужна только `migrate make`. В типах kysely-ctl 0.21 provider и migrationFolder
    // взаимоисключающие, но в рантайме провайдер отвечает за запуск, а папка — за make.
    ...({ migrationFolder: 'src/migrations' } as object),
  },
  seeds: {
    seedFolder: 'src/seeds',
    getSeedPrefix: getKnexTimestampPrefix,
  },
});
