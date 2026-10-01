import { readFile, writeFile } from 'node:fs/promises';
import { testEnvFromFile } from '../../packages/db/src/env.ts';
import { rankSimilar } from '../../packages/db/src/similar.ts';
import { createTestDatabase } from '../../packages/db/src/testing.ts';
import { RANKING_VERSION } from '../../packages/domain/src/similar.ts';

// Исследовательский прогон, НЕ отложенная приёмка 7.6. Снимок вне Git и только в
// одноразовой локальной БД. Секреты/контакты/описания поставщиков не нужны.
const snapshotPath = process.argv[2];
if (!snapshotPath) throw new Error('Укажите локальный JSON-снимок каталога');
const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8'));
const sources = JSON.parse(
  await readFile(new URL('../../docs/stage-7/resolver-vps-ru.json', import.meta.url), 'utf8'),
);
const negatives = [
  'Microsoft Windows электронный ключ активации',
  'Смартфон Honor 600 Lite',
  'Овсяный коктейль для похудения',
  'Процессор Intel Core i7',
  'Автомобильная шина зимняя',
  'Кофеварка рожковая электрическая',
  'Беспроводной маршрутизатор Wi-Fi',
  'Видеокарта NVIDIA RTX',
  'Крем для обуви из гладкой кожи',
  'Рулонные шторы на присосках',
];
Object.assign(process.env, testEnvFromFile(new URL('../../.env', import.meta.url)));
const testDb = await createTestDatabase();
try {
  const db = testDb.db;
  await db
    .insertInto('categories')
    .values(snapshot.categories.filter((c) => !c.parent_id))
    .execute();
  await db
    .insertInto('categories')
    .values(snapshot.categories.filter((c) => c.parent_id))
    .execute();
  await db.insertInto('suppliers').values(snapshot.suppliers).execute();
  for (let i = 0; i < snapshot.products.length; i += 500)
    await db
      .insertInto('products')
      .values(snapshot.products.slice(i, i + 500))
      .execute();
  const products = new Map(snapshot.products.map((p) => [p.id, p]));
  const cases = [];
  for (const entry of [
    ...sources.filter((s) => s.product),
    ...negatives.map((title) => ({
      source: 'synthetic-negative',
      product: { title, attributes: {} },
    })),
  ]) {
    const p = entry.product;
    const start = performance.now();
    const ranked = await rankSimilar(
      db,
      `${p.title} ${p.category_hint ?? ''} ${Object.values(p.attributes).join(' ')}`,
    );
    cases.push({
      source: entry.source,
      product_id: p.product_id,
      title: p.title,
      ranked_count: ranked.length,
      elapsed_ms: performance.now() - start,
      top5: ranked.slice(0, 5).map((r) => ({
        ...r,
        title: products.get(r.id).title,
        category_id: products.get(r.id).category_id,
      })),
    });
  }
  const report = {
    measured_at: new Date().toISOString(),
    ranking_version: RANKING_VERSION,
    scope:
      'Исследовательский прогон на снимке 6310 товаров; без фотографий, не held-out, Ozon не извлечён. Проценты качества не рассчитаны.',
    products: snapshot.products.length,
    unique_titles: new Set(snapshot.products.map((p) => p.title)).size,
    descriptions_under_50_chars: snapshot.products.filter((p) => p.description.length < 50).length,
    descriptions_with_sales_noise: snapshot.products.filter((p) =>
      /опт|заказ|доставк|телеграм|https|t.me/i.test(p.description),
    ).length,
    cases,
  };
  await writeFile(
    new URL('../../docs/stage-7/quality-exploratory.json', import.meta.url),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log({
    products: report.products,
    cases: cases.length,
    synthetic_negatives_nonempty: cases
      .filter((c) => c.source === 'synthetic-negative' && c.ranked_count > 0)
      .map((c) => c.title),
  });
} finally {
  await testDb.destroy();
}
