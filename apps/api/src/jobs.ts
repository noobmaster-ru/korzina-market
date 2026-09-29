import type { DB, JobQueue } from '@tema/db';
import type { Kysely } from 'kysely';
import { kyselyJobExecutor, type PgBossSender } from './catalog/writer-jobs.ts';

// Постановка задач pg-boss (§10) в транзакции записи (§3, §4 принцип 4): откатилась правка —
// задачи нет, worker видит задачу только после COMMIT. Как `pgBossCatalogJobs` у CatalogWriter,
// но для любой очереди — ею пользуются маршруты админки вне каталога (баннеры бота).

export interface TransactionalJobs {
  /**
   * Задача в транзакции `trx`. `null` — pg-boss не поставил задачу: с `singletonKey` такая уже
   * ждёт в очереди; без него — ошибка вызывающего кода.
   */
  send(
    trx: Kysely<DB>,
    queue: JobQueue,
    data: object,
    options?: { readonly singletonKey?: string },
  ): Promise<string | null>;
}

export function pgBossJobs(boss: PgBossSender): TransactionalJobs {
  return {
    async send(trx, queue, data, options = {}) {
      if (!trx.isTransaction) throw new Error(`${queue}: задача ставится только внутри транзакции`);
      return boss.send(queue, data, { db: kyselyJobExecutor(trx), ...options });
    },
  };
}
