import { rankSimilar } from '@tema/db';
import { RANKING_VERSION } from '@tema/domain';
import { createSearchStore, RESOLVE_QUEUE, type ResolveJob } from '@tema/marketplaces/service';
import type { PgBoss } from 'pg-boss';
import type { JobDeps } from '../jobs.ts';
export async function registerMarketplace(boss: PgBoss, deps: JobDeps): Promise<void> {
  const queue = { retryLimit: 0, expireInSeconds: 20, retentionSeconds: 120 };
  await boss.createQueue(RESOLVE_QUEUE, queue);
  await boss.updateQueue(RESOLVE_QUEUE, queue);
  const config = deps.config.marketplace ?? { enabled: false, sources: [] };
  if (!config.enabled || !deps.valkey) return;
  const store = createSearchStore({
    rankingVersion: RANKING_VERSION,
    redis: deps.valkey,
    config,
    enqueue: (job) => boss.send(RESOLVE_QUEUE, job),
    catalogVersion: async () =>
      (await deps.db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
        .catalog_version,
    rank: (product) =>
      rankSimilar(
        deps.db,
        `${product.title} ${product.category_hint ?? ''} ${Object.values(product.attributes).join(' ')}`,
      ),
    observe: (event) =>
      deps.logger.info(
        { ...event, parser_version: '1', ranking_version: RANKING_VERSION },
        'marketplace.resolve',
      ),
  });
  await boss.work<ResolveJob>(
    RESOLVE_QUEUE,
    { batchSize: 1, localConcurrency: 2 },
    async (jobs) => {
      for (const job of jobs) await store.run(job.data, job.signal);
    },
  );
}
