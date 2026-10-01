import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { sql } = await import(
  createRequire(new URL('../../packages/db/package.json', import.meta.url)).resolve('kysely')
);

import { testEnvFromFile } from '../../packages/db/src/env.ts';
import { rankSimilar } from '../../packages/db/src/similar.ts';
import { createTestDatabase } from '../../packages/db/src/testing.ts';

// Только одноразовая БД, никогда staging. Сравнение готового подбора с бюджетом §6.5.8.
Object.assign(process.env, testEnvFromFile(new URL('../../.env', import.meta.url)));
const db = await createTestDatabase();
try {
  const root = await db.db
    .insertInto('categories')
    .values({ title: 'Benchmark', parent_id: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const sub = await db.db
    .insertInto('categories')
    .values({ title: 'Пижамы', parent_id: root.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  const supplier = await db.db
    .insertInto('suppliers')
    .values({ name: 'Benchmark', description: '' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await sql`INSERT INTO products(title,description,category_id,supplier_id,price_rub,status)
    SELECT CASE WHEN n%7=0 THEN 'Платье женское' ELSE 'Пижама женская хлопок' END || ' №' || n,
      'Опт, доставка, онлайн заказ. Хлопок.',${sub.id}::uuid,${supplier.id}::uuid,50000,'published'
    FROM generate_series(1,50000) n`.execute(db.db);
  await sql`ANALYZE products`.execute(db.db);
  const measurements: number[] = [];
  for (let i = 0; i < 35; i++) {
    const start = performance.now();
    const results = await rankSimilar(db.db, i % 2 ? 'Пижама женская хлопок' : 'Платье женское');
    if (results.length > 500 || results.length === 0) throw new Error('Неверный набор кандидатов');
    if (i >= 5) measurements.push(performance.now() - start);
  }
  measurements.sort((a, b) => a - b);
  const report = {
    rows: 50000,
    samples: measurements.length,
    p50_ms: measurements[Math.floor(measurements.length * 0.5)],
    p95_ms: measurements[Math.floor(measurements.length * 0.95)],
    max_ms: measurements.at(-1),
    scope: 'один процесс, последовательные запросы, macOS + Docker PostgreSQL; не k6 и не VPS',
    measured_at: new Date().toISOString(),
  };
  await writeFile(
    new URL('../../docs/stage-7/ranking-50k.json', import.meta.url),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(report);
} finally {
  await db.destroy();
}
