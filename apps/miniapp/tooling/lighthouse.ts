// Lighthouse по прод-сборке (PLAN §5.3, §18 п. 4): `pnpm build`, затем `pnpm lighthouse`.
// Профиль §5.3 — Android среднего класса в Telegram, 4G + VPN (решение заказчика 29.09.2026):
// экран 390×719 @3x, 9 Мбит/с, RTT 70 мс + 100 мс VPN; CPU ×4 — от эталонной машины Lighthouse,
// на других множитель калибруется (CPU_TARGET_INDEX ниже). Мобильный профиль Lighthouse
// (1,6 Мбит/с, RTT 150 мс) — `LH_THROUGHPUT_KBPS=1638.4 LH_RTT_MS=250 pnpm lighthouse`: на нём FCP
// упирается в задержку одного запроса (≈ 0,94 с), а LCP — в загрузку JS, бюджеты не про него.
// Троттлинг применённый (devtools), а не симуляция Lantern: Lantern по локальному прогону, где JS
// приходит за миллисекунды, считал JS блокирующим скелетон и штрафовал bootstrap из инлайн-скрипта
// (+250 мс LCP вместо −880). Задержка запроса — RTT × 3,75, полоса — × 0,9: так Lighthouse
// переводит профиль в применённый (рукопожатия TCP и TLS на каждый запрос — с запасом). Холодный
// старт — с пустым кэшем, повторный — с HTTP-кэшем прошлого захода (ассеты immutable,
// index.html — 304). Значение метрики — медиана пяти прогонов (решение заказчика 29.09.2026: по
// трём повторный LCP на раннере CI вышел 1493 мс при бюджете 1500); отчёты медианных прогонов —
// в .lighthouse/ (в git не идут). Бюджет повторного LCP — 1600 мс (решение заказчика 29.09.2026):
// медиана на разных раннерах CI — 1477–1507 мс, и бюджет 1500 ронял сборку без изменений Mini App.
// lighthouse и chrome-launcher — в devDependencies корня: установка для сборки образов
// (--filter @tema/miniapp...) их не тянет. Chrome — установленный (на раннере CI он есть).
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse, { type Config, generateReport, type Result } from 'lighthouse';
import { startMeasureServer } from './measure-server.ts';

const appDir = join(import.meta.dirname, '..');
const RUNS = 5;
/** 4G + VPN (§5.3): RTT 70 мс + 100 мс, 9 Мбит/с. */
const RTT_MS = Number(process.env.LH_RTT_MS ?? 70 + 100);
const THROUGHPUT_KBPS = Number(process.env.LH_THROUGHPUT_KBPS ?? 9000);
/**
 * «CPU ×4» Lighthouse рассчитан на настольный ПК с индексом производительности ≈ 2000 — так он
 * получает телефон среднего класса с индексом ≈ 500. Множитель умножает скорость той машины, где
 * идёт замер: на Apple M4 индекс ≈ 4100 (×4 дал бы флагман), на раннере CI он в разы меньше.
 * Поэтому множитель — индекс машины (его меряет сам Lighthouse, `benchmarkIndex`) / 500: один и
 * тот же телефон и локально, и в CI. `LH_CPU` задаёт множитель вручную.
 */
const CPU_TARGET_INDEX = 2000 / 4;

/** Telegram для Android, класс AVERAGE (§5.3): свечения и размытие на месте. */
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; SM-A546B; wv) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Version/4.0 Chrome/129.0.6668.100 Mobile Safari/537.36 ' +
  'Telegram-Android/11.2.3 (Samsung SM-A546B; Android 14; SDK 34; AVERAGE)';

/** Launch params во фрагменте URL, как их передаёт Telegram (§5.2); подпись мок не проверяет. */
function launchParams(): string {
  const initData = new URLSearchParams({
    user: JSON.stringify({ id: 1, first_name: 'Lighthouse' }),
    auth_date: '1759040000',
    signature: 'bGg',
    hash: '0123456789abcdef',
  });
  return new URLSearchParams({
    tgWebAppData: initData.toString(),
    tgWebAppVersion: '9.1',
    tgWebAppPlatform: 'android',
    tgWebAppThemeParams: JSON.stringify({ bg_color: '#ffffff', text_color: '#000000' }),
  }).toString();
}

function config(warm: boolean, cpu: number): Config {
  return {
    extends: 'lighthouse:default',
    settings: {
      onlyCategories: ['performance'],
      formFactor: 'mobile',
      screenEmulation: {
        mobile: true,
        width: 390,
        height: 719,
        deviceScaleFactor: 3,
        disabled: false,
      },
      emulatedUserAgent: USER_AGENT,
      throttlingMethod: 'devtools',
      throttling: {
        rttMs: RTT_MS,
        throughputKbps: THROUGHPUT_KBPS,
        requestLatencyMs: RTT_MS * 3.75,
        downloadThroughputKbps: THROUGHPUT_KBPS * 0.9,
        uploadThroughputKbps: THROUGHPUT_KBPS * 0.9,
        cpuSlowdownMultiplier: cpu,
      },
      // Повторный старт: кэш прошлого захода не сбрасываем.
      disableStorageReset: warm,
    },
  };
}

type Pass = 'cold' | 'warm';

interface Metric {
  pass: Pass;
  audit: string;
  label: string;
  /** Бюджет §5.3; нет — только в отчёт. */
  max?: number;
  unit: 'мс' | '';
}

const METRICS: readonly Metric[] = [
  { pass: 'cold', audit: 'first-contentful-paint', label: 'FCP скелетона', max: 1000, unit: 'мс' },
  {
    pass: 'cold',
    audit: 'largest-contentful-paint',
    label: 'LCP холодного старта',
    max: 2500,
    unit: 'мс',
  },
  {
    pass: 'cold',
    audit: 'cumulative-layout-shift',
    label: 'CLS холодного старта',
    max: 0.05,
    unit: '',
  },
  // INP в лаборатории не измерить (§5.3: < 200 мс — по RUM); TBT — ориентир.
  { pass: 'cold', audit: 'total-blocking-time', label: 'TBT холодного старта', unit: 'мс' },
  { pass: 'warm', audit: 'first-contentful-paint', label: 'FCP повторного старта', unit: 'мс' },
  {
    pass: 'warm',
    audit: 'largest-contentful-paint',
    label: 'LCP повторного старта',
    max: 1600,
    unit: 'мс',
  },
  {
    pass: 'warm',
    audit: 'cumulative-layout-shift',
    label: 'CLS повторного старта',
    max: 0.05,
    unit: '',
  },
];

async function measure(url: string, port: number, warm: boolean, cpu: number): Promise<Result> {
  const result = await lighthouse(
    url,
    { port, logLevel: 'error', output: 'json' },
    config(warm, cpu),
  );
  if (!result) throw new Error('Lighthouse не вернул результат');
  if (result.lhr.runtimeError) {
    throw new Error(
      `Lighthouse: ${result.lhr.runtimeError.code} ${result.lhr.runtimeError.message}`,
    );
  }
  return result.lhr;
}

function value(lhr: Result, audit: string): number {
  const numeric = lhr.audits[audit]?.numericValue;
  if (numeric === undefined) throw new Error(`нет метрики ${audit}`);
  return numeric;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

const format = (metric: Metric, n: number) =>
  metric.unit === 'мс' ? `${Math.round(n)} мс` : n.toFixed(3);

async function main(): Promise<number> {
  const server = await startMeasureServer({ dist: join(appDir, 'dist') });
  const chrome = await chromeLauncher.launch({
    // На раннере CI (Ubuntu 24.04) песочница Chrome упирается в AppArmor.
    chromeFlags: ['--headless=new', ...(process.env.CI ? ['--no-sandbox'] : [])],
  });
  const runs: Record<Pass, Result[]> = { cold: [], warm: [] };
  let cpu = Number(process.env.LH_CPU);
  let index: number | undefined;
  try {
    const url = `${server.origin}/?v=lighthouse#${launchParams()}`;
    if (!(cpu > 0)) {
      // Калибровка: индекс машины из пробного прогона (он же прогревает Chrome).
      index = (await measure(url, chrome.port, false, 1)).environment.benchmarkIndex;
      cpu = Math.min(Math.max(index / CPU_TARGET_INDEX, 1), 20);
    }
    for (let i = 0; i < RUNS; i += 1) runs.cold.push(await measure(url, chrome.port, false, cpu));
    // Прогрев: повторный старт считается от кэша, который оставил заход до него.
    await measure(url, chrome.port, true, cpu);
    for (let i = 0; i < RUNS; i += 1) runs.warm.push(await measure(url, chrome.port, true, cpu));
  } finally {
    chrome.kill();
    await server.close();
  }

  let failed = 0;
  const machine = index === undefined ? 'задан LH_CPU' : `индекс машины ${Math.round(index)}`;
  console.log(
    `Lighthouse, медиана ${RUNS} прогонов (PLAN §5.3): 4G + VPN — ${THROUGHPUT_KBPS / 1000} Мбит/с, ` +
      `RTT ${RTT_MS} мс; CPU ×${cpu.toFixed(1)} (${machine})`,
  );
  for (const metric of METRICS) {
    const values = runs[metric.pass].map((lhr) => value(lhr, metric.audit));
    const result = median(values);
    const over = metric.max !== undefined && result > metric.max;
    if (over) failed += 1;
    const budget = metric.max === undefined ? '' : ` / бюджет ${format(metric, metric.max)}`;
    const all = values.map((n) => format(metric, n)).join(', ');
    console.log(`${over ? '✗' : '✓'} ${metric.label}: ${format(metric, result)}${budget} (${all})`);
  }

  // Отчёты медианного по LCP прогона — чтобы разбирать провал.
  const dir = join(appDir, '.lighthouse');
  await mkdir(dir, { recursive: true });
  for (const pass of ['cold', 'warm'] as const) {
    const lcp = median(runs[pass].map((lhr) => value(lhr, 'largest-contentful-paint')));
    const lhr = runs[pass].find((run) => value(run, 'largest-contentful-paint') === lcp);
    if (lhr) await writeFile(join(dir, `${pass}.html`), generateReport(lhr, 'html'));
  }
  console.log(`Отчёты: ${dir}`);
  return failed === 0 ? 0 : 1;
}

process.exitCode = await main();
