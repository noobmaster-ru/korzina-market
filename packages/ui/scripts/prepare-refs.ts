// Эталоны визуальной сверки (PLAN §18 п.3, методика §12.0):
//   baza_competitor/IMG_<id>.PNG → visual/refs/<id>.png (gitignored)
//   - Display P3 → sRGB по встроенному ICC-профилю (visual/lib/icc.ts); у 9303 и 9320 профиля
//     нет — они уже в sRGB и копируются как есть;
//   - обрезка y < 376 (статус-бар и хедер Telegram) → 1170×2156, (0,0) — верх webview.
// Берутся только экраны Mini App из refs.manifest.ts (без чата 9304 и бота 9286–9293).
//
//   pnpm --filter @tema/ui refs [-- <id> …] [--force] [--verify]
//
// Повторный запуск пропускает эталоны новее исходника и кода преобразования (--force —
// пересобрать). --verify (только macOS) сверяет преобразование с ColorSync:
// `sips --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc"` по всем пикселям
// и по опорным цветам §12.1.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { channelDistance, parseHex, pixelAt, type Rgb, toHex } from '../visual/lib/color.ts';
import { cropDevice } from '../visual/lib/image.ts';
import {
  PACKAGE_DIR,
  REF_DIR,
  refPath,
  SOURCE_HEIGHT,
  SOURCE_WIDTH,
  sourcePath,
  WEBVIEW_TOP,
} from '../visual/lib/paths.ts';
import { loadSourceSrgb } from '../visual/lib/source.ts';
import type { RGBAImage } from '../visual/lib/types.ts';
import { refsManifest } from '../visual/refs.manifest.ts';

const run = promisify(execFile);

/** Скрины без ICC-профиля, уже в sRGB (§12.0). Остальные обязаны нести Display P3. */
const SRGB_WITHOUT_PROFILE = new Set(['9303', '9320', '9447', '9468']);
/** `tg-header` §12.1: хедер Telegram над webview на всех скринах. */
const TG_HEADER = parseHex('#8CFF8C');
const SYSTEM_SRGB = '/System/Library/ColorSync/Profiles/sRGB Profile.icc';

/**
 * Опорные точки для --verify: device px полного кадра (до обрезки) и ожидаемый цвет §12.1.
 * Координаты сняты `measure` по эталонам: device = CSS × 3, y полного кадра = y эталона + 376.
 * Точки градиента — у самых углов карточки, поэтому допуск там тот же (±2).
 */
const VERIFY_POINTS: Array<{ id: string; x: number; y: number; token: string; hex: string }> = [
  { id: '9294', x: 585, y: 300, token: 'tg-header (до обрезки)', hex: '#8CFF8C' },
  { id: '9294', x: 60, y: 400, token: 'brand-blue (хедер, CSS 20; 8)', hex: '#0A80FB' },
  { id: '9294', x: 876, y: 880, token: 'important-bg («ВАЖНО!», 292; 168)', hex: '#202A36' },
  { id: '9294', x: 900, y: 904, token: 'important-fg (буква, 300; 176)', hex: '#FEF06B' },
  { id: '9294', x: 60, y: 850, token: 'gradient-notice, начало (20; 158)', hex: '#FEF9CF' },
  { id: '9294', x: 1110, y: 1402, token: 'gradient-notice, конец (370; 342)', hex: '#FEEB87' },
  { id: '9294', x: 750, y: 661, token: 'surface (поле поиска, 250; 95)', hex: '#FFFFFF' },
  { id: '9305', x: 585, y: 379, token: 'gradient-page, верх (195; 1)', hex: '#F8FAFE' },
];

interface Args {
  ids: string[];
  force: boolean;
  verify: boolean;
}

function parseArgs(argv: string[]): Args {
  const known = Object.keys(refsManifest);
  const ids = argv.filter((a) => !a.startsWith('--'));
  for (const id of ids) {
    if (!known.includes(id)) {
      throw new Error(`Нет эталона ${id} в refs.manifest.ts (есть: ${known.join(', ')})`);
    }
  }
  return {
    ids: ids.length ? ids : known,
    force: argv.includes('--force'),
    verify: argv.includes('--verify'),
  };
}

function mtime(path: string): number {
  return existsSync(path) ? statSync(path).mtimeMs : 0;
}

/** Код, от которого зависит результат: при его изменении эталоны пересобираются. */
const CODE_MTIME = Math.max(
  ...['scripts/prepare-refs.ts', 'visual/lib/icc.ts', 'visual/lib/source.ts'].map((p) =>
    mtime(join(PACKAGE_DIR, p)),
  ),
);

/**
 * Граница webview должна приходиться ровно на y = 376: строки 370–375 — сплошной
 * `tg-header`, в строке 376 его нет. Иначе в кадр попал хедер Telegram или срезан webview.
 */
function checkWebviewBoundary(id: string, img: RGBAImage): string[] {
  const problems: string[] = [];
  const isGreen = (x: number, y: number) => channelDistance(pixelAt(img, x, y), TG_HEADER) <= 2;
  for (let y = WEBVIEW_TOP - 6; y < WEBVIEW_TOP; y++) {
    let green = 0;
    for (let x = 0; x < img.width; x++) if (isGreen(x, y)) green++;
    if (green < img.width * 0.99) {
      problems.push(`${id}: строка ${y} не сплошной tg-header (${green}/${img.width})`);
    }
  }
  let green = 0;
  for (let x = 0; x < img.width; x++) if (isGreen(x, WEBVIEW_TOP)) green++;
  if (green > img.width * 0.05) {
    problems.push(`${id}: в строке ${WEBVIEW_TOP} остался tg-header (${green}/${img.width})`);
  }
  return problems;
}

async function writePng(path: string, img: RGBAImage): Promise<void> {
  // Эталоны непрозрачные — пишем RGB (меньше файл); pngjs при чтении вернёт RGBA.
  const png = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 4 } })
    .removeAlpha()
    .png({ compressionLevel: 6 })
    .toBuffer();
  await writeFile(path, png);
}

interface Result {
  id: string;
  status: 'записан' | 'актуален';
  profile: string;
  ms: number;
  problems: string[];
}

async function prepare(id: string, force: boolean): Promise<Result> {
  const src = sourcePath(id);
  const out = refPath(id);
  const started = performance.now();
  if (!force && mtime(out) > Math.max(mtime(src), CODE_MTIME)) {
    return { id, status: 'актуален', profile: '—', ms: 0, problems: [] };
  }
  const { image, profile } = await loadSourceSrgb(src);
  const problems: string[] = [];
  if (image.width !== SOURCE_WIDTH || image.height !== SOURCE_HEIGHT) {
    problems.push(`${id}: размер ${image.width}×${image.height}, ожидался 1170×2532`);
  }
  if (SRGB_WITHOUT_PROFILE.has(id) !== (profile === null)) {
    problems.push(
      `${id}: профиль «${profile ?? 'нет'}», ожидался ${SRGB_WITHOUT_PROFILE.has(id) ? 'без профиля (sRGB)' : 'Display P3'}`,
    );
  } else if (profile !== null && profile !== 'Display P3') {
    problems.push(`${id}: встроен «${profile}», ожидался Display P3`);
  }
  problems.push(...checkWebviewBoundary(id, image));
  const cropped = cropDevice(image, {
    x0: 0,
    y0: WEBVIEW_TOP,
    x1: image.width,
    y1: image.height,
  });
  await writePng(out, cropped);
  return {
    id,
    status: 'записан',
    profile: profile ?? 'нет (sRGB)',
    ms: performance.now() - started,
    problems,
  };
}

async function inPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Сверка с ColorSync: полный кадр (все каналы) и опорные цвета §12.1. */
async function verify(ids: string[]): Promise<boolean> {
  if (process.platform !== 'darwin' || !existsSync(SYSTEM_SRGB)) {
    console.error('--verify: нужен macOS (sips и системный профиль sRGB)');
    return false;
  }
  const dir = mkdtempSync(join(tmpdir(), 'tema-refs-verify-'));
  let ok = true;
  try {
    console.log('\nСверка с ColorSync (sips), все каналы полного кадра:');
    console.log('  id     макс  среднее  совпало  ±1');
    await inPool(ids, availableParallelism(), async (id) => {
      const colorSync = join(dir, `${id}.png`);
      await run('sips', ['--matchTo', SYSTEM_SRGB, sourcePath(id), '--out', colorSync]);
      const [{ image: ours }, theirs] = await Promise.all([
        loadSourceSrgb(sourcePath(id)),
        sharp(colorSync, { ignoreIcc: true })
          .removeAlpha()
          .ensureAlpha(1)
          .raw()
          .toBuffer({ resolveWithObject: true }),
      ]);
      const hist = [0, 0, 0];
      let max = 0;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < ours.data.length; i++) {
        if (i % 4 === 3) continue;
        const d = Math.abs((ours.data[i] ?? 0) - (theirs.data[i] ?? 0));
        max = Math.max(max, d);
        sum += d;
        n++;
        hist[Math.min(d, 2)] = (hist[Math.min(d, 2)] ?? 0) + 1;
      }
      const pct = (v = 0) => `${((v / n) * 100).toFixed(2)}%`.padStart(7);
      console.log(
        `  ${id}  ${String(max).padStart(4)}  ${(sum / n).toFixed(4)}  ${pct(hist[0])}  ${pct(hist[1])}`,
      );
      if (max > 2) ok = false;
    });
    console.log('\nОпорные цвета §12.1 (device px полного кадра):');
    const cache = new Map<string, RGBAImage>();
    for (const p of VERIFY_POINTS) {
      let img = cache.get(p.id);
      if (!img) {
        img = (await loadSourceSrgb(sourcePath(p.id))).image;
        cache.set(p.id, img);
      }
      const got: Rgb = pixelAt(img, p.x, p.y);
      const d = channelDistance(got, parseHex(p.hex));
      if (d > 2) ok = false;
      console.log(
        `  ${p.id} (${p.x}; ${p.y}) ${p.token.padEnd(30)} ожидали ${p.hex} получили ${toHex(got)}  Δ${d}`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return ok;
}

const args = parseArgs(process.argv.slice(2));
mkdirSync(REF_DIR, { recursive: true });
const started = performance.now();
const results = await inPool(args.ids, availableParallelism(), (id) => prepare(id, args.force));
const written = results.filter((r) => r.status === 'записан');
for (const r of results) {
  if (r.status === 'записан') {
    console.log(`  ${r.id}  ${r.profile.padEnd(11)} ${Math.round(r.ms)} мс`);
  }
}
const problems = results.flatMap((r) => r.problems);
console.log(
  `Эталоны: ${written.length} записано, ${results.length - written.length} актуальны → ` +
    `${relative(process.cwd(), REF_DIR) || '.'} за ${((performance.now() - started) / 1000).toFixed(1)} с`,
);
for (const p of problems) console.error(`  ✗ ${p}`);
let failed = problems.length > 0;
if (args.verify && !(await verify(args.ids.filter((id) => !SRGB_WITHOUT_PROFILE.has(id))))) {
  console.error('Сверка с ColorSync: расхождение больше 2 уровней');
  failed = true;
}
if (failed) process.exitCode = 1;
