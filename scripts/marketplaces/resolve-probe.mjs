// Живая диагностика адаптеров отдельно от CI; без внешних cookies и авторизации.

import { readFile, writeFile } from 'node:fs/promises';
import { resolveProduct } from '../../packages/marketplaces/src/index.ts';

const samples = JSON.parse(await readFile(new URL('./samples.json', import.meta.url), 'utf8'));
const wb = JSON.parse(
  await readFile(new URL('./wb-cdn-samples.json', import.meta.url), 'utf8'),
).map((r) => ({
  source: 'wildberries',
  url: `https://www.wildberries.ru/catalog/${r.url.match(/\/(\d+)\/info/)[1]}/detail.aspx`,
  case: 'public',
}));
const queue = [...wb, ...samples.filter((row) => row.source !== 'wildberries')];
const results = [];
// Последовательно: диагностика не обходит предел 1 загрузки на домен.
for (const row of queue) {
  const start = Date.now();
  let product, code;
  try {
    product = await resolveProduct(row.url, AbortSignal.timeout(20000));
  } catch (error) {
    code = error.code ?? 'source_unavailable';
  }
  results.push({ ...row, code, elapsed_ms: Date.now() - start, product });
  console.log(
    JSON.stringify({
      source: row.source,
      id: product?.product_id,
      code,
      elapsed_ms: Date.now() - start,
    }),
  );
}
await writeFile(
  process.argv[2] ?? '/tmp/tema-resolve-probe.json',
  `${JSON.stringify(results, null, 2)}\n`,
);
