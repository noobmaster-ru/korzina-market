import { type DB, type ImagesProcessJob, JOB_QUEUES } from '@tema/db';
import { CompiledQuery, type Kysely } from 'kysely';

// Постановка фоновых задач из CatalogWriter (PLAN §3: «задача ставится в той же транзакции»,
// §10 `images.process`). Задача пишется в таблицы pg-boss ТЕМ ЖЕ соединением и в той же
// транзакции, что и правка каталога: откат правки откатывает и задачу, а воркер видит задачу
// только после COMMIT — строка `product_images` к этому моменту уже есть.
//
// pg-boss 12 это умеет штатно: `boss.send(name, data, { db })`, где `db` — любой объект с
// `executeSql(text, values)` (интерфейс `IDatabase`; адаптер `fromKysely(trx)` в pg-boss делает
// ровно то же, что `kyselyJobExecutor` ниже). Outbox-таблица поэтому не нужна.
//
// Своя копия адаптера и структурный тип `PgBossSender` вместо импорта pg-boss: у apps/api пока
// нет зависимости pg-boss (её добавит оркестратор — missingDeps этапа 1.2). Экземпляр `PgBoss`
// подходит под `PgBossSender` без приведения типов.

/** Куда CatalogWriter ставит задачи. Реализация обязана писать задачу через `trx`. */
export interface CatalogJobs {
  /** `images.process` в транзакции `trx`: воркер увидит задачу только после COMMIT. */
  enqueueImage(trx: Kysely<DB>, job: ImagesProcessJob): Promise<void>;
}

/** Исполнитель SQL для pg-boss (`IDatabase` из pg-boss 12). */
export interface PgBossExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Часть API PgBoss (pg-boss 12), которой пользуется CatalogWriter. */
export interface PgBossSender {
  send(
    name: string,
    data: object,
    options: {
      readonly db: PgBossExecutor;
      readonly singletonKey?: string;
    },
  ): Promise<string | null>;
}

/**
 * SQL pg-boss через соединение транзакции Kysely — то же, что `fromKysely` из pg-boss 12
 * (dist/adapters/kysely.js): сырой запрос с параметрами `$1…`.
 */
export function kyselyJobExecutor(trx: Kysely<DB>): PgBossExecutor {
  return {
    async executeSql(text, values = []) {
      const result = await trx.executeQuery(CompiledQuery.raw(text, [...values]));
      return { rows: [...result.rows] };
    },
  };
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
