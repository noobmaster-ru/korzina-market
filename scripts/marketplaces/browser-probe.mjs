// Отдельная ручная диагностика JS-страниц; не обход CAPTCHA, не часть worker/CI.
import { writeFile } from 'node:fs/promises';
import { chromium } from '../../apps/miniapp/node_modules/@playwright/test/index.mjs';

const proxy = process.env.PROBE_PROXY;
const browser = await chromium.launch({
  channel: 'chrome',
  ...(proxy ? { proxy: { server: proxy } } : {}),
});
const rows = [];
try {
  for (const url of [
    'https://www.wildberries.ru/catalog/201304460/detail.aspx',
    'https://www.ozon.ru/product/plate-1599981568/',
    'https://market.yandex.ru/card/pizhama-mozuleva/4715107147',
  ]) {
    const page = await browser.newPage();
    const start = Date.now();
    let status, error;
    try {
      status = (await page.goto(url, { timeout: 12000, waitUntil: 'domcontentloaded' }))?.status();
      // Диагностика доступности после выполнения JS, не бюджет продуктового resolver.
      await page.waitForTimeout(8000);
    } catch (e) {
      error = e.name;
    }
    const state = await page
      .evaluate(() => ({
        title: document.title,
        json_ld: [...document.querySelectorAll('script[type="application/ld+json"]')]
          .slice(0, 20)
          .map((s) => {
            try {
              return JSON.parse(s.textContent);
            } catch {
              return null;
            }
          }),
      }))
      .catch(() => ({ title: '', json_ld: [] }));
    // Сохраняем только признаки Product, без cookies/HTML/offer-продавцов.
    const products = [];
    function visit(value, depth = 0) {
      if (!value || depth > 15 || typeof value !== 'object') return;
      if (value['@type'] === 'Product') products.push({ name: value.name, sku: value.sku });
      for (const child of Object.values(value).slice(0, 100)) visit(child, depth + 1);
    }
    visit(state.json_ld);
    rows.push({ url, status, error, title: state.title, products, elapsed_ms: Date.now() - start });
    console.log(rows.at(-1));
    await page.close();
  }
  await writeFile(
    process.argv[2] ?? '/tmp/tema-browser-probe.json',
    `${JSON.stringify(
      {
        measured_at: new Date().toISOString(),
        scope: proxy
          ? 'Chrome на macOS, весь HTTP(S) и DNS через SOCKS на VPS в РФ'
          : 'Chrome на macOS, прямое соединение',
        rows,
      },
      null,
      2,
    )}\n`,
  );
} finally {
  await browser.close();
}
