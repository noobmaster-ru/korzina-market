// Растровые примитивы: PNG (pngjs — синхронно и без нативных зависимостей), вырезка,
// перевод прямоугольников CSS px → device px (§12.0: CSS px = px / 3).
import { PNG } from 'pngjs';
import { DPR } from '../harness/shared.ts';
import type { RectCss, RGBAImage } from './types.ts';

/** Плотность пикселей эталонов и снимков Playwright (iPhone @3x, §18 п.3) — из shared.ts. */
export { DPR };

/** Прямоугольник в device px с целыми границами: [x0, x1) × [y0, y1). */
export interface DeviceRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function createImage(width: number, height: number, fill?: readonly number[]): RGBAImage {
  const data = new Uint8Array(width * height * 4);
  if (fill) {
    const [r = 0, g = 0, b = 0, a = 255] = fill;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { width, height, data };
}

/** PNG любого формата (палитра, 16 бит, серый, альфа) → RGBA 8 бит. */
export function decodePng(buf: Buffer): RGBAImage {
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: png.data };
}

/**
 * RGBA → PNG. Сжатие слабое: файлы сравнения одноразовые, а zlib на уровне 9 для кадра
 * 1170×2156 заметно медленнее.
 */
export function encodePng(img: RGBAImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  return PNG.sync.write(png, { deflateLevel: 3 });
}

/** Буфер PNG или готовая картинка → картинка. */
export function toImage(input: RGBAImage | Buffer): RGBAImage {
  return Buffer.isBuffer(input) ? decodePng(input) : input;
}

/**
 * CSS px → device px. `round` — ближайшая граница (регион сравнения, вырезка);
 * `outer` — наружу, чтобы прямоугольник целиком накрыл всё, что задето (маски).
 * Результат обрезан по картинке и может быть пустым (x1 ≤ x0).
 */
export function rectToDevice(
  rect: RectCss,
  width: number,
  height: number,
  mode: 'round' | 'outer' = 'round',
): DeviceRect {
  const lo = mode === 'outer' ? Math.floor : Math.round;
  const hi = mode === 'outer' ? Math.ceil : Math.round;
  // Поправка на ошибку округления float: 72.7 * 3 = 218.10000000000002 не должно давать 219.
  const eps = 1e-6;
  const clampX = (v: number) => Math.min(width, Math.max(0, v));
  const clampY = (v: number) => Math.min(height, Math.max(0, v));
  return {
    x0: clampX(lo(rect.x * DPR + (mode === 'outer' ? eps : 0))),
    y0: clampY(lo(rect.y * DPR + (mode === 'outer' ? eps : 0))),
    x1: clampX(hi((rect.x + rect.width) * DPR - (mode === 'outer' ? eps : 0))),
    y1: clampY(hi((rect.y + rect.height) * DPR - (mode === 'outer' ? eps : 0))),
  };
}

export function deviceToCss(r: DeviceRect): RectCss {
  return { x: r.x0 / DPR, y: r.y0 / DPR, width: (r.x1 - r.x0) / DPR, height: (r.y1 - r.y0) / DPR };
}

/** Вырезка в device px (копия). */
export function cropDevice(img: RGBAImage, r: DeviceRect): RGBAImage {
  const w = Math.max(0, r.x1 - r.x0);
  const h = Math.max(0, r.y1 - r.y0);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((r.y0 + y) * img.width + r.x0) * 4;
    out.set(img.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

/** Вырезка в CSS px. */
export function cropCss(img: RGBAImage, rect: RectCss): RGBAImage {
  return cropDevice(img, rectToDevice(rect, img.width, img.height));
}

/** Увеличение ближайшим соседом — рассмотреть деталь попиксельно. */
export function scaleNearest(img: RGBAImage, factor: number): RGBAImage {
  const k = Math.max(1, Math.round(factor));
  const out = createImage(img.width * k, img.height * k);
  for (let y = 0; y < out.height; y++) {
    const sy = Math.floor(y / k);
    for (let x = 0; x < out.width; x++) {
      const s = (sy * img.width + Math.floor(x / k)) * 4;
      const d = (y * out.width + x) * 4;
      out.data[d] = img.data[s] ?? 0;
      out.data[d + 1] = img.data[s + 1] ?? 0;
      out.data[d + 2] = img.data[s + 2] ?? 0;
      out.data[d + 3] = img.data[s + 3] ?? 255;
    }
  }
  return out;
}
