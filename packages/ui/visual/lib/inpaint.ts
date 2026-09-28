// Стирание оверлеев эталона из фикстур: фикстура вырезана из того же эталона, с которым идёт
// сверка, и всё, что компонент рисует поверх фото (бейдж, сердце, подпись, точки), в ней уже есть.
// Такой оверлей эталона находит пару в кадре всегда — история проходила бы, даже если компонент
// ничего не нарисовал (ревью этапа 2.2). Поэтому оверлеи стираются: помеченные пиксели
// заливаются по уцелевшим соседям — гладко, без собственных границ.
//
// Модуль без зависимостей от Node: его используют и scripts/extract-fixtures.ts (поле `erase`
// у FixtureEntry — фикстура чистая сразу), и загрузчик историй в браузере
// (visual/fixtures-manifest/product.ts — стирание оверлеев фото по замеренной геометрии).
import type { RectCss } from './types.ts';

/** Скруглённый прямоугольник в device px картинки. */
export interface DevBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
}

/** Точка (cx; cy) — внутри скруглённого прямоугольника. */
export function inBox(cx: number, cy: number, b: DevBox): boolean {
  if (cx < b.x0 || cx > b.x1 || cy < b.y0 || cy > b.y1) return false;
  const qx = Math.max(b.x0 + b.r - cx, 0, cx - (b.x1 - b.r));
  const qy = Math.max(b.y0 + b.r - cy, 0, cy - (b.y1 - b.r));
  return qx * qx + qy * qy <= b.r * b.r;
}

/** Сколько шагов сглаживания заливки: полосы от фактуры на краю расходятся на ≈20 px. */
const SMOOTH_STEPS = 60;

/**
 * Заливает помеченные пиксели: сначала средним ближайших уцелевших слева, справа, сверху и снизу
 * с весом 1 / расстояние (читает только уцелевшие пиксели — от порядка обхода не зависит), затем
 * SMOOTH_STEPS шагов усреднения по 4 соседям внутри помеченного (уцелевшие не меняются): без него
 * фактура на краю тянется полосами, и у полос есть границы.
 */
export function inpaint(
  data: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  mask: Uint8Array,
): void {
  const fill: Array<[number, number, number, number]> = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      let sw = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      const take = (nx: number, ny: number, d: number) => {
        const j = (ny * w + nx) * 4;
        sw += 1 / d;
        r += (data[j] ?? 0) / d;
        g += (data[j + 1] ?? 0) / d;
        b += (data[j + 2] ?? 0) / d;
      };
      for (let nx = x - 1; nx >= 0; nx--) {
        if (!mask[y * w + nx]) {
          take(nx, y, x - nx);
          break;
        }
      }
      for (let nx = x + 1; nx < w; nx++) {
        if (!mask[y * w + nx]) {
          take(nx, y, nx - x);
          break;
        }
      }
      for (let ny = y - 1; ny >= 0; ny--) {
        if (!mask[ny * w + x]) {
          take(x, ny, y - ny);
          break;
        }
      }
      for (let ny = y + 1; ny < h; ny++) {
        if (!mask[ny * w + x]) {
          take(x, ny, ny - y);
          break;
        }
      }
      if (sw > 0) fill.push([(y * w + x) * 4, r / sw, g / sw, b / sw]);
    }
  }
  // Значения помеченных пикселей — во float, по 3 канала; сглаживание — метод Якоби.
  const index = new Int32Array(w * h).fill(-1);
  fill.forEach(([i], k) => {
    index[i / 4] = k;
  });
  let cur = new Float32Array(fill.length * 3);
  fill.forEach(([, r, g, b], k) => {
    cur.set([r, g, b], k * 3);
  });
  let next = new Float32Array(cur.length);
  const value = (p: number, c: number, src: Float32Array) => {
    const k = index[p] ?? -1;
    return k >= 0 ? (src[k * 3 + c] ?? 0) : (data[p * 4 + c] ?? 0);
  };
  for (let step = 0; step < SMOOTH_STEPS; step++) {
    fill.forEach(([i], k) => {
      const p = i / 4;
      const x = p % w;
      const y = (p - x) / w;
      const around = [
        x > 0 ? p - 1 : p,
        x < w - 1 ? p + 1 : p,
        y > 0 ? p - w : p,
        y < h - 1 ? p + w : p,
      ];
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const q of around) sum += value(q, c, cur);
        next[k * 3 + c] = sum / 4;
      }
    });
    [cur, next] = [next, cur];
  }
  fill.forEach(([i], k) => {
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(cur[k * 3 + c] ?? 0);
  });
}

/**
 * Оверлей эталона для стирания из фикстуры: скруглённый прямоугольник в CSS px эталона
 * (абсолютные координаты, как `rect` фикстуры). Круг — `radius: width / 2`.
 */
export interface EraseShape extends RectCss {
  radius?: number;
  /** Что стираем — для notes и отчёта. */
  what?: string;
}

/**
 * Подпись плитки эталона — строки текста (замер `match #111827 … --tol 90`: рамка глифов строки
 * ± 1,33, высота 16,67 — cap и выносные): её рисует CategoryTile, впечатанная сверялась бы сама
 * с собой. Стирается по строкам, чтобы не задеть картинку рядом.
 */
export function tileLabel(lines: readonly RectCss[]): EraseShape[] {
  return lines.map((line) => ({ ...line, what: 'подпись плитки' }));
}

/**
 * Запас стирания наружу, device px: край сглаживания оверлея и погрешность замера ±1/3 CSS px.
 */
export const ERASE_GROW = 2;

/**
 * Стирает фигуры из вырезки: `origin` — левый верхний угол вырезки в device px эталона,
 * фигуры — в CSS px эталона. Меняет `data` на месте.
 */
export function eraseShapes(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  origin: { x: number; y: number },
  shapes: readonly EraseShape[],
  dpr = 3,
): void {
  const mask = new Uint8Array(width * height);
  for (const shape of shapes) {
    const b: DevBox = {
      x0: shape.x * dpr - origin.x - ERASE_GROW,
      y0: shape.y * dpr - origin.y - ERASE_GROW,
      x1: (shape.x + shape.width) * dpr - origin.x + ERASE_GROW,
      y1: (shape.y + shape.height) * dpr - origin.y + ERASE_GROW,
      r: Math.max((shape.radius ?? 0) * dpr + ERASE_GROW, 0),
    };
    const xa = Math.max(Math.floor(b.x0), 0);
    const xb = Math.min(Math.ceil(b.x1), width - 1);
    const ya = Math.max(Math.floor(b.y0), 0);
    const yb = Math.min(Math.ceil(b.y1), height - 1);
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        if (inBox(x + 0.5, y + 0.5, b)) mask[y * width + x] = 1;
      }
    }
  }
  inpaint(data, width, height, mask);
}
