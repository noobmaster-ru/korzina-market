import {
  type DB,
  type ImagesProcessJob,
  JOB_QUEUES,
  kyselyJobExecutor,
  type PgBossExecutor,
  type PgBossSender,
} from '@tema/db';
import type { Kysely } from 'kysely';

export { kyselyJobExecutor, type PgBossExecutor, type PgBossSender };

// Постановка фоновых задач из CatalogWriter (PLAN §3: «задача ставится в той же транзакции»,
// §10 `images.process`). Задача пишется в таблицы pg-boss ТЕМ ЖЕ соединением и в той же
// транзакции, что и правка каталога: откат правки откатывает и задачу, а воркер видит задачу
// только после COMMIT — строка `product_images` к этому моменту уже есть.
//
// pg-boss 12 это умеет штатно: `boss.send(name, data, { db })`, где `db` — любой объект с
// `executeSql(text, values)` (интерфейс `IDatabase`; адаптер `fromKysely(trx)` в pg-boss делает
// ровно то же, что `kyselyJobExecutor` из @tema/db). Outbox-таблица поэтому не нужна.
//
// Адаптер и структурный тип `PgBossSender` — из @tema/db (общие с apps/bot и apps/worker):
// экземпляр `PgBoss` подходит под `PgBossSender` без приведения типов.

/** Куда CatalogWriter ставит задачи. Реализация обязана писать задачу через `trx`. */
export interface CatalogJobs {
  /** `images.process` в транзакции `trx`: воркер увидит задачу только после COMMIT. */
  enqueueImage(trx: Kysely<DB>, job: ImagesProcessJob): Promise<void>;
}

/**
 * CatalogJobs поверх pg-boss. `boss` — запущенный экземпляр (`await boss.start()`): pg-boss
 * берёт настройки очереди (повторы, сроки) из своего кэша очередей, поэтому очередь должна
 * существовать — её создаёт worker при старте (apps/worker/src/jobs/images-process.ts).
 */
export function pgBossCatalogJobs(boss: PgBossSender): CatalogJobs {
  return {
    async enqueueImage(trx, job) {
      if (!trx.isTransaction) {
        throw new Error('images.process ставится только внутри транзакции CatalogWriter');
      }
      const id = await boss.send(JOB_QUEUES.imagesProcess, job, { db: kyselyJobExecutor(trx) });
      if (id === null) {
        // ON CONFLICT DO NOTHING в pg-boss: без singletonKey такого быть не должно.
        throw new Error('pg-boss не поставил задачу images.process');
      }
    },
  };
}
