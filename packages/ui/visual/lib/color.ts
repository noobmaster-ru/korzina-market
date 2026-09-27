// Цвета: замер в точке и перевод в hex. Картинки — уже в sRGB (эталоны после prepare-refs,
// снимки Playwright), поэтому hex сравним с токенами §12.1 напрямую.
import { DPR } from './image.ts';
import type { RGBAImage } from './types.ts';

export type Rgb = [number, number, number];

export function toHex([r, g, b]: Rgb): string {
  const h = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

export function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) throw new Error(`Ожидался цвет #RRGGBB, получено «${hex}»`);
  return [
    Number.parseInt(m[1] ?? '0', 16),
    Number.parseInt(m[2] ?? '0', 16),
    Number.parseInt(m[3] ?? '0', 16),
  ];
}

/** Цвет device-пикселя (альфа игнорируется: эталоны и снимки непрозрачные). */
export function pixelAt(img: RGBAImage, x: number, y: number): Rgb {
  const i = (y * img.width + x) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
}

/** Device-пиксель, в который попадает точка (CSS px): CSS 10 → device 30, CSS 10,5 → 31. */
export function cssToDevicePx(css: number): number {
  return Math.floor(css * DPR + 1e-6);
}

/**
 * Средний цвет вокруг точки (CSS px): квадрат ±radiusCss (в device px — округлённо) вокруг
 * device-пикселя, содержащего точку; без радиуса — один пиксель. Обрезается по картинке.
 */
export function sampleColor(img: RGBAImage, xCss: number, yCss: number, radiusCss = 0): string {
  const cx = cssToDevicePx(xCss);
  const cy = cssToDevicePx(yCss);
  if (cx < 0 || cy < 0 || cx >= img.width || cy >= img.height) {
    throw new Error(
      `Точка (${xCss}; ${yCss}) вне картинки ${img.width / DPR}×${img.height / DPR} CSS px`,
    );
  }
  const r = Math.max(0, Math.round(radiusCss * DPR));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let y = Math.max(0, cy - r); y <= Math.min(img.height - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(img.width - 1, cx + r); x++) {
      const [pr, pg, pb] = pixelAt(img, x, y);
      sr += pr;
      sg += pg;
      sb += pb;
      n++;
    }
  }
  return toHex([sr / n, sg / n, sb / n]);
}

/** Наибольшее расхождение по каналам. */
export function channelDistance(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}
