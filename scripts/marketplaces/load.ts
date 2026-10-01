import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { sql } = await import(
  createRequire(new URL('../../packages/db/package.json', import.meta.url)).resolve('kysely')
);

import { testEnvFromFile } from '../../packages/db/src/env.ts';
import { rankSimilar } from '../../packages/db/src/similar.ts';
import { RANKING_VERSION } from '../../packages/domain/src/similar.ts';
import type { SourceProduct } from '../../packages/marketplaces/src/extract.ts';
import { createSearchStore } from '../../packages/marketplaces/src/service.ts';
import { productLink } from '../../packages/marketplaces/src/url.ts';

// Реальные обработчики Fastify/Postgres/Valkey, но inject, не сетевой k6/бот/VPS.
// Все записи — только в одноразовой БД и изолированном префиксе Redis.
Object.assign(process.env, testEnvFromFile(new URL('../../.env', import.meta.url)));
const { createTestContext, signUser, randomTelegramUser } = await import(
  '../../apps/api/test/helpers.ts'
);
let store: ReturnType<typeof createSearchStore>;
const ctx = await createTestContext({
  deps: {
    marketplace: {
      start: (...a) => store.start(...a),
      read: (...a) => store.read(...a),
      run: (...a) => store.run(...a),
      refresh: (...a) => store.refresh(...a),
    },
  },
});
try {
  const db = ctx.db;
  await db
    .updateTable('app_settings')
    .set({ rate_limit_per_min: 100000, search_rate_limit_per_min: 100000 })
    .execute();
  const root = await db
    .insertInto('categories')
    .values({ title: 'Женщинам', parent_id: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const sub = await db
    .insertInto('categories')
    .values({ title: 'Пижамы', parent_id: root.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  const supplier = await db
    .insertInto('suppliers')
    .values({ name: 'Load fixture' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await sql`INSERT INTO products(title,description,category_id,supplier_id,price_rub,status)
    SELECT CASE WHEN n%7=0 THEN 'Платье женское' ELSE 'Пижама женская хлопок' END || ' №' || n,
      'Опт, доставка, хлопок.',${sub.id}::uuid,${supplier.id}::uuid,50000,'published'
    FROM generate_series(1,50000) n`.execute(db);
  await sql`ANALYZE products`.execute(db);
  const url = 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147';
  const product: SourceProduct = {
    ...productLink(new URL(url)),
    title: 'Пижама женская хлопок',
    attributes: {},
    extraction_method: 'json-ld',
    parser_version: '1',
    fetched_at: new Date().toISOString(),
  };
  store = createSearchStore({
    redis: ctx.valkey.client,
    rankingVersion: RANKING_VERSION,
    config: { enabled: true, sources: ['yandex-market'] },
    enqueue: async (job) => {
      await store.run(job, AbortSignal.timeout(20000));
      return true;
    },
    resolve: async () => product,
    catalogVersion: async () => 1,
    rank: (p) => rankSimilar(db, p.title),
  });
  const auth = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: `tma ${signUser(randomTelegramUser())}` },
  });
  if (auth.statusCode !== 200) throw new Error(`bootstrap ${auth.statusCode}`);
  const token = auth.json().session.token;
  const started = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/search/by-link',
    headers: { authorization: `Bearer ${token}` },
    payload: { url },
  });
  if (started.statusCode !== 200) throw new Error(`start ${started.statusCode}`);
  const id = started.json().search_id;
  const times = { cached_page: [], ordinary_search: [], parallel_rank: [] } as Record<
    string,
    number[]
  >;
  const measureApi = async (key: string, path: string) => {
    for (let i = 0; i < 65; i++) {
      const start = performance.now();
      const result = await ctx.app.inject({
        method: 'GET',
        url: path,
        headers: { authorization: `Bearer ${token}` },
      });
      if (result.statusCode !== 200) throw new Error(`${key} ${result.statusCode}`);
      if (i >= 5) times[key].push(performance.now() - start);
    }
  };
  await Promise.all([
    measureApi('cached_page', `/api/v1/search/by-link/${id}`),
    measureApi('ordinary_search', '/api/v1/search?q=пижама'),
    (async () => {
      for (let i = 0; i < 35; i++) {
        const start = performance.now();
        await rankSimilar(db, 'Пижама женская хлопок');
        if (i >= 5) times.parallel_rank.push(performance.now() - start);
      }
    })(),
  ]);
  const metrics = Object.fromEntries(
    Object.entries(times).map(([key, values]) => {
      values.sort((a, b) => a - b);
      return [
        key,
        {
          samples: values.length,
          p50_ms: values[Math.floor(values.length * 0.5)],
          p95_ms: values[Math.floor(values.length * 0.95)],
          max_ms: values.at(-1),
        },
      ];
    }),
  );
  const report = {
    measured_at: new Date().toISOString(),
    rows: 50000,
    ranking_version: RANKING_VERSION,
    scope:
      '3 одновременных потока: готовая страница Fastify inject, обычный поиск, подбор. macOS/Docker, синтетический каталог, источник fixture; не k6, не сеть, не бот/VPS.',
    metrics,
  };
  await writeFile(
    new URL('../../docs/stage-7/load-local.json', import.meta.url),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(report);
} finally {
  await ctx.close();
}
