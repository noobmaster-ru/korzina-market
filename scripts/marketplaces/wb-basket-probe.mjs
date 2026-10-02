// Ручной исследовательский CLI (PLAN §6.5.10, 7.10.1), не продуктовый загрузчик.
// Наблюдает обычную страницу в новом профиле без аккаунта. API/worker браузер не импортируют.
import { lookup } from 'node:dns/promises';
import { writeFile } from 'node:fs/promises';
import { launch as launchChrome } from 'chrome-launcher';
import { chromium } from '../../apps/miniapp/node_modules/@playwright/test/index.mjs';
import { basketLink } from '../../packages/marketplaces/src/basket.ts';
import {
  probeEndpoint,
  probeJsonShape,
  probePageState,
} from '../../packages/marketplaces/src/basket-probe.ts';
import { publicAddress } from '../../packages/marketplaces/src/http.ts';

const MAX_JSON = 1024 * 1024;
const TIMEOUT_MS = 30000;
async function input() {
  let raw = '';
  for await (const chunk of process.stdin) {
    raw += chunk.toString();
    if (raw.length > 2048) throw new Error('invalid_url');
  }
  return basketLink(raw);
}

async function probe(link) {
  const mode = process.env.PROBE_MODE ?? 'headless';
  if (!['headless', 'headed', 'cdp', 'cdp-headless'].includes(mode))
    throw new Error('invalid_mode');
  const proxy = process.env.PROBE_PROXY;
  const addresses = await lookup('www.wildberries.ru', { all: true });
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address)))
    throw new Error('invalid_destination');
  let chrome;
  let browser;
  const start = Date.now();
  let timedOut = false;
  const close = async () => {
    if (browser) await browser.close().catch(() => undefined);
    if (chrome) await chrome.kill();
  };
  const deadline = setTimeout(() => {
    timedOut = true;
    void close();
  }, TIMEOUT_MS);
  const report = {
    measured_at: new Date().toISOString(),
    mode,
    network: proxy ? 'configured_proxy' : 'local_direct',
    scope: 'anonymous_diagnostic_only_not_a_basket_resolver',
    state: 'source_unavailable',
    elapsed_ms: 0,
    responses: [],
    basket_response: null,
  };
  try {
    let context;
    if (mode.startsWith('cdp')) {
      chrome = await launchChrome({
        startingUrl: 'about:blank',
        logLevel: 'silent',
        chromeFlags: [
          ...(mode === 'cdp-headless' ? ['--headless=new'] : []),
          ...(proxy ? [`--proxy-server=${proxy}`] : []),
        ],
      });
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${chrome.port}`, {
        timeout: 10000,
      });
      context = browser.contexts()[0];
    } else {
      browser = await chromium.launch({
        channel: 'chrome',
        headless: mode === 'headless',
        timeout: 15000,
        ...(proxy ? { proxy: { server: proxy } } : {}),
      });
      context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    }
    const page = await context.newPage();
    const pending = new Set();
    let documentStatus;
    const endpoint = `https://wbx-api-gateway.wildberries.ru/share-basket/api/v1/basket/${link.share_id}`;
    page.on('download', (download) => void download.cancel());
    page.on('popup', (popup) => void popup.close());
    page.on('response', (response) => {
      const type = response.request().resourceType();
      if (type === 'document' && response.request().frame() === page.mainFrame())
        documentStatus = response.status();
      if (['document', 'xhr', 'fetch'].includes(type) && report.responses.length < 100)
        report.responses.push({
          ...probeEndpoint(response.url(), link.share_id),
          status: response.status(),
          resource_type: type,
        });
      // Только ответ ровно этой общей корзины, не рекомендации и не личная корзина.
      if (response.url() !== endpoint || response.status() !== 200 || pending.size > 0) return;
      const task = (async () => {
        const body = await response.body();
        if (body.length > MAX_JSON) return;
        const value = JSON.parse(body.toString('utf8'));
        report.basket_response = {
          ...probeEndpoint(endpoint, link.share_id),
          fields: probeJsonShape(value),
          items_count: Array.isArray(value.items) ? value.items.length : null,
        };
      })().catch(() => undefined);
      pending.add(task);
      void task.finally(() => pending.delete(task));
    });
    try {
      await page.goto(link.canonical_url, { waitUntil: 'domcontentloaded', timeout: 12000 });
      // Время диагностики SPA/JS, не бюджет одиночного продуктового resolver.
      await page.waitForTimeout(15000);
      const text = await page.locator('body').innerText({ timeout: 1500 });
      report.state = probePageState(documentStatus, text);
      await Promise.allSettled(pending);
      if (report.basket_response) report.state = 'basket_json_observed';
    } catch (error) {
      report.state =
        timedOut || error.name === 'TimeoutError' ? 'navigation_timeout' : 'browser_error';
    }
    if (timedOut) report.state = 'navigation_timeout';
    report.document_status = documentStatus;
  } finally {
    clearTimeout(deadline);
    await close();
    report.elapsed_ms = Date.now() - start;
  }
  return report;
}

try {
  const report = await probe(await input());
  // Сырые URL, headers, cookies, HTML и содержимое корзины не сохраняются.
  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (process.argv[2]) await writeFile(process.argv[2], output, { mode: 0o600 });
  process.stdout.write(output);
  process.exitCode = report.state === 'basket_json_observed' ? 0 : 2;
} catch (error) {
  // Исключения Playwright могут включать URL/логи навигации — их не печатаем.
  process.stderr.write(
    `${error.code === 'invalid_url' || error.message === 'invalid_url' ? 'invalid_url' : 'probe_failed'}\n`,
  );
  process.exitCode = 1;
}
