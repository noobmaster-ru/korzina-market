// Визуальная сверка историй Storybook с эталонами скриншотов (PLAN §18 п.3, этап 2.3).
//
//   pnpm --filter @tema/ui visual:compare -- <storyId…> [--ref 9294] [--region x,y,w,h]
//        [--scroll 72.7] [--tol 2] [--min-within 0.95] [--threshold 0.1] [--out dir]
//        [--no-manifest-masks] [--url http://127.0.0.1:6006]
//   pnpm --filter @tema/ui visual:compare -- --all        # все истории с тегом `visual` и ref
//   pnpm --filter @tema/ui visual:compare -- --list       # истории с тегом `visual`
//
// Стенд: --url или STORYBOOK_URL, иначе запущенный `pnpm --filter @tema/ui storybook` (:6006),
// иначе харнесс поднимает свой `storybook dev` и гасит его в конце.
// Результаты — в visual/.output/<storyId>/ (или --out, относительно packages/ui): review.png —
// сводный лист (эталон, кадр, оверлей, границы с подписями), картинки visual/lib (overlay,
// edges, diff, side-by-side), frame.png — кадр целиком, result.json. stdout — тот же JSON,
// stderr — краткая сводка. Код выхода 1, если хоть одна история не прошла критерий.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { captureStory, launchBrowser, newCaptureContext } from '../visual/harness/capture.ts';
import type { RectCss } from '../visual/harness/shared.ts';
import { ensureStorybook, fetchStories, fetchVisualStories } from '../visual/harness/storybook.ts';
import {
  outputDirFor,
  summarize,
  type Verification,
  type VerifyOptions,
  verifyCapture,
} from '../visual/harness/verify.ts';

const USAGE = `Использование:
  visual:compare -- <storyId…> [--ref id] [--region x,y,w,h] [--scroll y] [--tol 2]
                   [--min-within 0.95] [--threshold t] [--out dir] [--no-manifest-masks] [--url URL]
  visual:compare -- --all | --list`;

function fail(message: string): never {
  process.stderr.write(`${message}\n\n${USAGE}\n`);
  process.exit(2);
}

function num(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) fail(`--${name}: ожидалось число, получено «${value}»`);
  return parsed;
}

function rect(value: string | undefined): RectCss | undefined {
  if (value === undefined) return undefined;
  const parts = value.split(',').map((part) => Number(part.trim()));
  const [x, y, width, height] = parts;
  if (
    parts.length !== 4 ||
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined ||
    parts.some((part) => !Number.isFinite(part))
  ) {
    fail(`--region: ожидалось x,y,w,h в CSS px, получено «${value}»`);
  }
  return { x, y, width, height };
}

// pnpm передаёт разделитель `--` в скрипт как есть.
const argv = process.argv.slice(2);
if (argv[0] === '--') argv.shift();

const { values: args, positionals: storyIds } = parseArgs({
  args: argv,
  allowPositionals: true,
  allowNegative: true,
  options: {
    all: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    ref: { type: 'string' },
    region: { type: 'string' },
    scroll: { type: 'string' },
    tol: { type: 'string' },
    'min-within': { type: 'string' },
    threshold: { type: 'string' },
    out: { type: 'string' },
    url: { type: 'string' },
    'manifest-masks': { type: 'boolean', default: true },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}
if (!args.all && !args.list && storyIds.length === 0) fail('Не указаны истории.');

const options: VerifyOptions = {
  ref: args.ref,
  region: rect(args.region),
  tolCss: num('tol', args.tol),
  minWithinTol: num('min-within', args['min-within']),
  threshold: num('threshold', args.threshold),
  useManifestMasks: args['manifest-masks'],
};
const scrollY = num('scroll', args.scroll);

const log = (line: string) => process.stderr.write(`${line}\n`);
const storybook = await ensureStorybook({ url: args.url });
log(
  storybook.owned
    ? `Поднят storybook dev: ${storybook.url}`
    : `Storybook: ${storybook.url} (уже запущен)`,
);

let exitCode = 0;
try {
  if (args.list) {
    const stories = await fetchVisualStories(storybook.url);
    process.stdout.write(
      `${JSON.stringify(
        stories.map(({ id, title, name, importPath }) => ({ id, title, name, importPath })),
        null,
        2,
      )}\n`,
    );
  } else {
    const known = new Map((await fetchStories(storybook.url)).map((entry) => [entry.id, entry]));
    const ids = args.all
      ? (await fetchVisualStories(storybook.url)).map((entry) => entry.id)
      : storyIds;
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      fail(`Нет таких историй: ${unknown.join(', ')}. Список: visual:compare -- --list`);
    }
    if (ids.length > 1 && args.out) fail('--out работает только с одной историей.');

    const browser = await launchBrowser();
    const results: Array<Record<string, unknown>> = [];
    try {
      const context = await newCaptureContext(browser);
      const page = await context.newPage();
      for (const id of ids) {
        const capture = await captureStory(page, storybook.url, id, { scrollY });
        if (!(options.ref ?? capture.visual?.ref)) {
          // --all: история с тегом visual, но без эталона (например, состояние без скрина).
          log(`SKIP ${id}: нет parameters.visual.ref`);
          results.push({ storyId: id, skipped: 'нет parameters.visual.ref' });
          continue;
        }
        const outDir = args.out ? resolve(args.out) : outputDirFor(id);
        await mkdir(outDir, { recursive: true });
        const verification: Verification = await verifyCapture(capture, { ...options, outDir });
        const { verdict, result } = verification;
        const report = {
          storyId: id,
          ref: verification.ref,
          pass: verdict.pass,
          failures: verdict.failures,
          criteria: { tolCss: verdict.tolCss, minWithinTol: verdict.minWithinTol },
          scrollTop: verification.scrollTop,
          region: result.region,
          diffRatio: result.diffRatio,
          diffPixels: result.diffPixels,
          comparedPixels: result.comparedPixels,
          edge: result.edge,
          color: result.color,
          files: { ...verification.files, report: join(outDir, 'result.json') },
        };
        await writeFile(join(outDir, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
        results.push(report);
        if (!verdict.pass) exitCode = 1;

        log(
          `${verdict.pass ? 'OK  ' : 'FAIL'} ${id} ↔ ${verification.ref}: ${summarize(verification)}`,
        );
        for (const failure of verdict.failures) log(`     ${failure}`);
        // Сводный лист — первым: его удобнее всего открыть и посмотреть целиком.
        log(`     review     ${verification.files.review}`);
        log(`     overlay    ${verification.files.overlay}`);
        log(`     edges      ${verification.files.edges}`);
        log(`     diff       ${verification.files.diff}`);
        log(`     sideBySide ${verification.files.sideBySide}`);
        log(`     frame      ${verification.files.frame}`);
      }
      await context.close();
    } finally {
      await browser.close();
    }
    process.stdout.write(
      `${JSON.stringify(results.length === 1 ? results[0] : results, null, 2)}\n`,
    );
  }
} finally {
  await storybook.stop();
}
process.exit(exitCode);
