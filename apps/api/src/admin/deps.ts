import type { Database } from '@tema/db';
import { createS3Client } from '@tema/storage/s3';
import { createCatalogWriter, type PgBossSender, pgBossCatalogJobs } from '../catalog/writer.ts';
import { pgBossJobs } from '../jobs.ts';
import type { Logger } from '../logger.ts';
import { type AdminConfig, loadAdminConfig } from './config.ts';
import type { AdminDeps } from './context.ts';

// Зависимости admin API для main.ts (PLAN §11). Отдельный модуль, потому что тянет клиент S3
// (`@tema/storage/s3` → aws4fetch): в бандл api он попадает только через main.ts, и тогда
// aws4fetch должен быть в dependencies apps/api (forbidBundledDependencies в vite.config.ts).
//
// Подключение в main.ts (после `db`):
//   const boss = new PgBoss({ connectionString: config.databaseUrl, schema: 'pgboss',
//     application_name: 'tema-api', supervise: false, schedule: false });
//   boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));
//   await boss.start();
//   const admin = createAdminDeps({ db, boss, logger });   // → buildApp({ …, admin })
//   … при остановке: await boss.stop({ graceful: true });
// pg-boss нужен CatalogWriter: задача `images.process` пишется в той же транзакции, что и
// правка каталога (src/catalog/writer-jobs.ts). Очереди создаёт worker при старте.

export interface CreateAdminDepsOptions {
  readonly db: Database;
  /** Запущенный PgBoss (`await boss.start()`): подходит под структурный `PgBossSender`. */
  readonly boss: PgBossSender;
  readonly logger: Logger;
  /** Окружение; по умолчанию `process.env`. Ошибка — текст без значений (config.ts). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Готовый конфиг вместо окружения (тесты). */
  readonly config?: AdminConfig;
}

export function createAdminDeps(options: CreateAdminDepsOptions): AdminDeps {
  const config = options.config ?? loadAdminConfig(options.env);
  if (config.s3 === null) {
    options.logger.warn(
      'admin: S3 не настроен (S3_BUCKET, S3_ENDPOINT, S3_REGION и ключи) — загрузка фото выключена',
    );
  }
  if (config.ipAllowlist.length > 0) {
    options.logger.info({ entries: config.ipAllowlist.length }, 'admin: включён IP allowlist');
  }
  return {
    writer: createCatalogWriter({ db: options.db, jobs: pgBossCatalogJobs(options.boss) }),
    jobs: pgBossJobs(options.boss),
    uploads: config.s3 === null ? null : createS3Client(config.s3),
    config,
  };
}
