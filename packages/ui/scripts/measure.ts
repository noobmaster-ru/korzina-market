// Замеры по эталонам для вёрстки по §12 (координаты — CSS px от верха webview, шаг 1/3).
//
//   pnpm --filter @tema/ui measure -- <refId | путь.png> <команда> …
//
//   color <x> <y> [r]                    цвет в точке; r — усреднение по квадрату ±r CSS px
//   row <y> <x0> <x1> [--tol n]          переходы цвета вдоль горизонтали: края, отступы,
//   col <x> <y0> <y1> [--tol n]          толщины линий (соседние пиксели ближе tol — один отрезок)
//   bbox <x> <y> <w> <h> [--bg #hex] [--tol n]
//                                        рамка «не фона» в области: текст, иконки, cap-height;
//                                        фон по умолчанию — самый частый цвет по периметру
//   match <hex> <x> <y> <w> <h> [--tol n] рамка пикселей заданного цвета (лого, декор)
//   crop <x> <y> <w> <h> <out.png> [--scale n]
//                                        вырезка; --scale — увеличение ближайшим соседом
//   gradient <x0> <y0> <x1> <y1> [n]     цвета в n точках отрезка (по умолчанию 5)
//
// Вместо refId можно передать PNG (например, снимок Playwright @3x) — те же координаты.
// Эталонов нет — `pnpm --filter @tema/ui refs`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  channelDistance,
  cssToDevicePx,
  parseHex,
  pixelAt,
  type Rgb,
  sampleColor,
  toHex,
} from '../visual/lib/color.ts';
import {
  cropDevice,
  DPR,
  decodePng,
  encodePng,
  rectToDevice,
  scaleNearest,
} from '../visual/lib/image.ts';
import { loadRef } from '../visual/lib/refs.ts';
import type { RGBAImage } from '../visual/lib/types.ts';

const USAGE = `measure <refId | файл.png> <команда> …
  color <x> <y> [r]
  row <y> <x0> <x1> [--tol n]
  col <x> <y0> <y1> [--tol n]
  bbox <x> <y> <w> <h> [--bg #hex] [--tol n]
  match <hex> <x> <y> <w> <h> [--tol n]
  crop <x> <y> <w> <h> <out.png> [--scale n]
  gradient <x0> <y0> <x1> <y1> [n]
Координаты — CSS px от верха webview (device px / ${DPR}).`;

/** CSS px с точностью 0,01 (шаг сетки — 1/3). */
function css(devicePx: number): string {
  return (devicePx / DPR).toFixed(2);
}

function num(value: string | undefined, name: string): number {
  const n = Number(value?.replace(',', '.'));
  if (value === undefined || !Number.isFinite(n)) throw new Error(`${name}: ожидалось число`);
  return n;
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
}

async function load(source: string): Promise<RGBAImage> {
  return /\.png$/i.test(source) ? decodePng(readFileSync(resolve(source))) : loadRef(source);
}

/** Отрезки близких цветов вдоль линии device-пикселей. */
function runs(
  pixels: Rgb[],
  tol: number,
): Array<{ from: number; to: number; first: Rgb; last: Rgb }> {
  const out: Array<{ from: number; to: number; first: Rgb; last: Rgb }> = [];
  pixels.forEach((p, i) => {
    const cur = out.at(-1);
    if (cur && channelDistance(cur.last, p) <= tol) {
      cur.to = i + 1;
      cur.last = p;
    } else {
      out.push({ from: i, to: i + 1, first: p, last: p });
    }
  });
  return out;
}

function printRuns(axis: 'x' | 'y', start: number, pixels: Rgb[], tol: number): void {
  const list = runs(pixels, tol);
  const limit = 200;
  for (const r of list.slice(0, limit)) {
    const color =
      toHex(r.first) === toHex(r.last) ? toHex(r.first) : `${toHex(r.first)}→${toHex(r.last)}`;
    const len = r.to - r.from;
    console.log(
      `${axis} ${css(start + r.from).padStart(7)} – ${css(start + r.to).padEnd(7)} ` +
        `(${css(len).padStart(6)})  ${color}`,
    );
  }
  if (list.length > limit) console.log(`… ещё ${list.length - limit} отрезков, сузьте диапазон`);
}

/** Самый частый цвет по периметру области. */
function borderColor(img: RGBAImage, r: ReturnType<typeof rectToDevice>): Rgb {
  const counts = new Map<string, { n: number; c: Rgb }>();
  const add = (x: number, y: number) => {
    const c = pixelAt(img, x, y);
    const key = toHex(c);
    const e = counts.get(key);
    if (e) e.n++;
    else counts.set(key, { n: 1, c });
  };
  for (let x = r.x0; x < r.x1; x++) {
    add(x, r.y0);
    add(x, r.y1 - 1);
  }
  for (let y = r.y0; y < r.y1; y++) {
    add(r.x0, y);
    add(r.x1 - 1, y);
  }
  let best: { n: number; c: Rgb } = { n: 0, c: [0, 0, 0] };
  for (const e of counts.values()) if (e.n > best.n) best = e;
  return best.c;
}

function printBox(img: RGBAImage, area: ReturnType<typeof rectToDevice>, hit: (c: Rgb) => boolean) {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = area.y0; y < area.y1; y++) {
    for (let x = area.x0; x < area.x1; x++) {
      if (!hit(pixelAt(img, x, y))) continue;
      n++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
  }
  if (n === 0) {
    console.log('ничего не найдено');
    return;
  }
  console.log(
    `x ${css(x0)}  y ${css(y0)}  w ${css(x1 - x0)}  h ${css(y1 - y0)}  ` +
      `(право ${css(x1)}, низ ${css(y1)}; ${n} device px)`,
  );
}

async function main(argv: string[]): Promise<void> {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  const tolFlag = flag(args, '--tol');
  const bgFlag = flag(args, '--bg');
  const scaleFlag = flag(args, '--scale');
  const [source, command, ...rest] = args;
  if (!source || !command) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const img = await load(source);

  switch (command) {
    case 'color': {
      const x = num(rest[0], 'x');
      const y = num(rest[1], 'y');
      const r = rest[2] === undefined ? 0 : num(rest[2], 'r');
      const hex = sampleColor(img, x, y, r);
      const [cr, cg, cb] = parseHex(hex);
      console.log(
        `${hex}  rgb(${cr}, ${cg}, ${cb})  device (${cssToDevicePx(x)}; ${cssToDevicePx(y)})` +
          (r ? ` ±${Math.round(r * DPR)} px` : ''),
      );
      return;
    }
    case 'row':
    case 'col': {
      const fixed = cssToDevicePx(num(rest[0], command === 'row' ? 'y' : 'x'));
      const a = Math.max(0, Math.round(num(rest[1], 'от') * DPR));
      const limit = command === 'row' ? img.width : img.height;
      const b = Math.min(limit, Math.round(num(rest[2], 'до') * DPR));
      const tol = tolFlag === undefined ? 2 : num(tolFlag, '--tol');
      const pixels: Rgb[] = [];
      for (let i = a; i < b; i++) {
        pixels.push(command === 'row' ? pixelAt(img, i, fixed) : pixelAt(img, fixed, i));
      }
      console.log(
        `${command === 'row' ? 'строка y' : 'столбец x'} = ${css(fixed)} (device ${fixed}), tol ${tol}`,
      );
      printRuns(command === 'row' ? 'x' : 'y', a, pixels, tol);
      return;
    }
    case 'bbox': {
      const area = rectToDevice(
        {
          x: num(rest[0], 'x'),
          y: num(rest[1], 'y'),
          width: num(rest[2], 'w'),
          height: num(rest[3], 'h'),
        },
        img.width,
        img.height,
      );
      const bg = bgFlag ? parseHex(bgFlag) : borderColor(img, area);
      const tol = tolFlag === undefined ? 24 : num(tolFlag, '--tol');
      console.log(`фон ${toHex(bg)}, tol ${tol}`);
      printBox(img, area, (c) => channelDistance(c, bg) > tol);
      return;
    }
    case 'match': {
      const target = parseHex(rest[0] ?? '');
      const area = rectToDevice(
        {
          x: num(rest[1], 'x'),
          y: num(rest[2], 'y'),
          width: num(rest[3], 'w'),
          height: num(rest[4], 'h'),
        },
        img.width,
        img.height,
      );
      const tol = tolFlag === undefined ? 12 : num(tolFlag, '--tol');
      console.log(`цвет ${toHex(target)}, tol ${tol}`);
      printBox(img, area, (c) => channelDistance(c, target) <= tol);
      return;
    }
    case 'crop': {
      const out = rest[4];
      if (!out) throw new Error('crop: не указан файл');
      const area = rectToDevice(
        {
          x: num(rest[0], 'x'),
          y: num(rest[1], 'y'),
          width: num(rest[2], 'w'),
          height: num(rest[3], 'h'),
        },
        img.width,
        img.height,
      );
      let piece = cropDevice(img, area);
      if (scaleFlag) piece = scaleNearest(piece, num(scaleFlag, '--scale'));
      const path = resolve(out);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, encodePng(piece));
      console.log(`${path}  ${piece.width}×${piece.height} px`);
      return;
    }
    case 'gradient': {
      const [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) => num(rest[i], `коорд. ${i + 1}`)) as [
        number,
        number,
        number,
        number,
      ];
      const n = Math.max(2, rest[4] === undefined ? 5 : Math.round(num(rest[4], 'n')));
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = Math.min(x0 + (x1 - x0) * t, img.width / DPR - 1 / DPR);
        const y = Math.min(y0 + (y1 - y0) * t, img.height / DPR - 1 / DPR);
        console.log(
          `t ${t.toFixed(2)}  (${x.toFixed(2)}; ${y.toFixed(2)})  ${sampleColor(img, x, y)}`,
        );
      }
      return;
    }
    default:
      console.log(USAGE);
      process.exitCode = 1;
  }
}

await main(process.argv.slice(2));
