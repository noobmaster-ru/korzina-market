import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { parseEnv } from 'node:util';
import { BasketError, basketLink, resolveBasket } from '../../packages/marketplaces/src/basket.ts';
import {
  MarketplaceError,
  productLink,
  resolveProduct,
  wildberriesResource,
} from '../../packages/marketplaces/src/index.ts';

// Ручной живой прогон, не CI: ссылка только через stdin, наружу только счётчики.
const started = performance.now();
const signal = AbortSignal.timeout(120000);
let raw = '';
let db;
let redis;
const prefix = `tema-basket-probe:${randomUUID()}:`;
const report = {
  mode: process.env.PROBE_CATALOG === 'true' ? 'catalog' : 'metadata',
  status: 'failed',
};
try {
  try {
    const env = parseEnv(await readFile(new URL('../../.env', import.meta.url), 'utf8'));
    for (const key of ['DATABASE_URL', 'VALKEY_URL', 'TEST_VALKEY_URL'])
      if (process.env[key] === undefined && env[key] !== undefined) process.env[key] = env[key];
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('config');
  }
  for await (const chunk of process.stdin) {
    raw += chunk.toString('utf8');
    if (raw.length > 2048) throw new BasketError('invalid_url');
  }
  basketLink(raw);
  let basket, items;
  if (report.mode === 'catalog') {
    const uri = new URL(process.env.DATABASE_URL ?? '');
    // Проба не меняет каталог: только SELECT в сессиях PostgreSQL.
    uri.searchParams.set('options', '-c default_transaction_read_only=on');
    const { createDb } = await import('../../packages/db/src/client.ts');
    const { rankSimilar } = await import('../../packages/db/src/similar.ts');
    const { productIsVisible } = await import('../../packages/db/src/visibility.ts');
    const { createBasketStore } = await import('../../packages/marketplaces/src/basket-service.ts');
    const { RANKING_VERSION } = await import('../../packages/domain/src/index.ts');
    let Redis;
    try {
      ({ Redis } = createRequire(import.meta.url)('iovalkey'));
    } catch {
      ({ Redis } = createRequire(new URL('../../apps/api/package.json', import.meta.url))(
        'iovalkey',
      ));
    }
    const valkeyUrl = process.env.TEST_VALKEY_URL || process.env.VALKEY_URL;
    if (!valkeyUrl) throw new Error('config');
    redis = new Redis(valkeyUrl, {
      keyPrefix: prefix,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      commandTimeout: 1500,
    });
    redis.on('error', () => {});
    db = createDb({
      connectionString: uri.href,
      maxConnections: 1,
      applicationName: 'tema-basket-probe',
      statementTimeoutMs: 5000,
      onPoolError: () => {},
    });
    report.database_read_only =
      (
        await db
          .selectNoFrom((eb) =>
            eb.fn('current_setting', [eb.val('default_transaction_read_only')]).as('mode'),
          )
          .executeTakeFirstOrThrow()
      ).mode === 'on';
    if (!report.database_read_only) throw new Error('read_only');
    report.catalog_visible_count = Number(
      (
        await db
          .selectFrom('products as p')
          .select((eb) => eb.fn.countAll().as('count'))
          .where(productIsVisible('p'))
          .executeTakeFirstOrThrow()
      ).count,
    );
    let job;
    const store = createBasketStore({
      redis,
      enabled: true,
      config: { enabled: true, sources: ['wildberries'] },
      rankingVersion: RANKING_VERSION,
      enqueue: async (value) => {
        job = value;
        return true;
      },
      catalogVersion: async () =>
        (await db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
          .catalog_version,
      rank: (product) =>
        rankSimilar(
          db,
          `${product.title} ${product.category_hint ?? ''} ${Object.values(product.attributes).join(' ')}`,
        ),
    });
    const session = await store.start('probe', raw);
    if (!job) throw new Error('queue');
    await store.run(job, signal);
    const result = await store.read('probe', session.id);
    if (result.status !== 'ready' || !result.basket)
      throw new BasketError(result.code ?? 'source_unavailable');
    basket = result.basket;
    items = result.items ?? [];
    report.with_candidates = items.filter((item) => item.ranked.length).length;
    report.selected = items.filter((item) => item.selected).length;
  } else {
    basket = await resolveBasket(raw, signal);
    items = [];
    const seen = new Map();
    for (const row of basket.items) {
      let value = seen.get(row.product_id);
      if (!value) {
        try {
          value = {
            source: await resolveProduct(
              `https://www.wildberries.ru/catalog/${row.product_id}/detail.aspx`,
              signal,
            ),
          };
        } catch (error) {
          value = { code: error instanceof MarketplaceError ? error.code : 'source_unavailable' };
        }
        seen.set(row.product_id, value);
      }
      items.push({ ...row, ...value });
    }
  }
  report.status = 'ready';
  report.total = basket.items.length;
  report.unique_products = new Set(basket.items.map((row) => row.product_id)).size;
  report.metadata = items.filter((item) => item.source).length;
  report.with_attributes = items.filter(
    (item) => item.source && Object.keys(item.source.attributes).length,
  ).length;
  report.outside_cdn_map = basket.items.filter((row) => {
    try {
      wildberriesResource(
        productLink(new URL(`https://www.wildberries.ru/catalog/${row.product_id}/detail.aspx`)),
      );
      return false;
    } catch {
      return true;
    }
  }).length;
  report.errors = {};
  for (const item of items)
    if (item.code) report.errors[item.code] = (report.errors[item.code] ?? 0) + 1;
} catch (error) {
  report.code =
    error instanceof BasketError || error instanceof MarketplaceError ? error.code : 'probe_failed';
  process.exitCode = 2;
} finally {
  // Удаляется только случайный префикс этой пробы. Ни FLUSHDB, ни чужих сессий.
  if (redis) {
    try {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
        if (keys.length) await redis.del(...keys.map((key) => key.slice(prefix.length)));
        cursor = next;
      } while (cursor !== '0');
    } catch {
      report.cleanup_failed = true;
      process.exitCode = 2;
    } finally {
      redis.disconnect();
    }
  }
  if (db) {
    try {
      await db.destroy();
    } catch {
      report.cleanup_failed = true;
      process.exitCode = 2;
    }
  }
  report.elapsed_ms = Math.round(performance.now() - started);
  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (process.argv[2]) await writeFile(process.argv[2], output, { mode: 0o600 });
  process.stdout.write(output);
}
