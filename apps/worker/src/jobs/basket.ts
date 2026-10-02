import { rankSimilar } from '@tema/db';
import { RANKING_VERSION } from '@tema/domain';
import {
  BASKET_QUEUE,
  BASKET_TASK_MS,
  type BasketJob,
  createBasketStore,
} from '@tema/marketplaces/basket-service';
import type { PgBoss } from 'pg-boss';
import type { JobDeps } from '../jobs.ts';

export async function registerBasket(boss: PgBoss, deps: JobDeps): Promise<void> {
  const queue = { retryLimit: 0, expireInSeconds: BASKET_TASK_MS / 1000, retentionSeconds: 120 };
  await boss.createQueue(BASKET_QUEUE, queue);
  await boss.updateQueue(BASKET_QUEUE, queue);
  const config = deps.config.marketplace;
  if (
    !deps.config.basketSearch ||
    !config?.enabled ||
    !config.sources.includes('wildberries') ||
    !deps.valkey
  )
    return;
  const store = createBasketStore({
    redis: deps.valkey,
    config,
    enabled: true,
    rankingVersion: RANKING_VERSION,
    enqueue: (job) => boss.send(BASKET_QUEUE, job),
    catalogVersion: async () =>
      (await deps.db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
        .catalog_version,
    rank: (product) =>
      rankSimilar(
        deps.db,
        `${product.title} ${product.category_hint ?? ''} ${Object.values(product.attributes).join(' ')}`,
      ),
    observe: (event) =>
      deps.logger.info({ ...event, ranking_version: RANKING_VERSION }, 'marketplace.basket'),
  });
  // Отдельная очередь; глобальный lease в Valkey ограничивает корзины и при нескольких worker.
  await boss.work<BasketJob>(BASKET_QUEUE, { batchSize: 1, localConcurrency: 1 }, async (jobs) => {
    for (const job of jobs) await store.run(job.data, job.signal);
  });
}
