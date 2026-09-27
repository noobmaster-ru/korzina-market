// Сравнение снимка с эталоном (PLAN §18 п.3): метрика границ, цветовая метрика и пиксельный
// diff (pixelmatch). Критерий этапа «оверлей расходится не больше чем на 1–2 px» ⇔
// edge.p95Css ≤ 2 и высокие withinTolRatio в обе стороны (≥ 0,95 — рабочее значение
// по умолчанию у Storybook-сверки), и в сравнении есть хотя бы один пиксель вне масок.
// Цвет (±1 уровень по §12.0) меряет `color`: в вердикт он не входит, его читают в отчёте.
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pixelmatch from 'pixelmatch';
import {
  DEFAULT_EDGE_THRESHOLD,
  detectOrientedEdges,
  squaredDistanceToEdges,
  squaredDistanceToOrientedEdges,
} from './edges.ts';
import {
  createImage,
  cropDevice,
  type DeviceRect,
  DPR,
  deviceToCss,
  encodePng,
  rectToDevice,
  toImage,
} from './image.ts';
import { getRefEntry, loadRef } from './refs.ts';
import type { RectCss, RGBAImage } from './types.ts';

export interface CompareOptions {
  /** Область сравнения (CSS px в координатах эталона); по умолчанию — весь кадр. */
  region?: RectCss;
  /** Дополнительные маски (CSS px в координатах эталона). */
  masks?: RectCss[];
  /** Маски и compareOnly из манифеста; по умолчанию true, если эталон задан как { refId }. */
  useManifestMasks?: boolean;
  /**
   * Порог pixelmatch (0…1), по умолчанию 0,03 — ≈ 8 уровней яркости (порог — доля
   * максимальной разницы в YIQ, ≈ 255 уровней). При 0,1 diff не видел перекраску на 20 уровней.
   */
  threshold?: number;
  /** Допуск расхождения границ, CSS px (по умолчанию 2). */
  tolCss?: number;
  /** Куда писать картинки сравнения; без него файлы не пишутся. */
  outDir?: string;
  /** Префикс имён файлов (по умолчанию `compare`). */
  name?: string;
  /** Сверх контракта: сравнивать только эти области (объединение), как compareOnly манифеста. */
  compareOnly?: RectCss[];
  /** Сверх контракта: порог модуля Собеля для карты границ (по умолчанию 30). */
  edgeThreshold?: number;
}

export interface EdgeMetrics {
  /** Число граничных пикселей эталона и снимка, которые идут в метрику (вне масок и пояса у них). */
  refEdges: number;
  actualEdges: number;
  /** Расстояние от границ эталона до ближайшей границы снимка, CSS px. */
  meanCss: number;
  p95Css: number;
  maxCss: number;
  /** Доля границ эталона, у которых граница снимка не дальше tolCss. */
  withinTolRatio: number;
  /** То же в обратную сторону: от границ снимка до эталона (лишние элементы, «хвосты»). */
  reverseP95Css: number;
  reverseWithinTolRatio: number;
}

/**
 * Расхождение цвета: для каждого пикселя — наибольшее |Δ| по каналам R, G, B (уровни 0…255).
 * Считается вне масок и дальше 1 CSS px от границ обеих картинок: сглаживание краёв и сдвиг
 * на долю пикселя меряет метрика границ, здесь остаются заливки, градиенты и тени.
 */
export interface ColorMetrics {
  /** Сколько пикселей вошло в оценку. */
  pixels: number;
  mean: number;
  p95: number;
  p99: number;
  max: number;
}

/** Порог pixelmatch по умолчанию. */
export const DEFAULT_DIFF_THRESHOLD = 0.03;

export interface CompareResult {
  /** Фактическая область сравнения (после обрезки по обоим кадрам), CSS px. */
  region: RectCss;
  diffPixels: number;
  /** Пикселей вне масок; 0 — область целиком под масками или вне compareOnly. */
  comparedPixels: number;
  diffRatio: number;
  edge: EdgeMetrics;
  /** Сверх контракта: расхождение цвета вне границ (см. ColorMetrics). */
  color: ColorMetrics;
  /** Абсолютные пути PNG (пустые строки, если outDir не задан). */
  files: {
    overlay: string;
    diff: string;
    edges: string;
    sideBySide: string;
    actual: string;
    ref: string;
  };
}

type RefInput = RGBAImage | Buffer | { refId: string };

function isRefId(ref: RefInput): ref is { refId: string } {
  return !Buffer.isBuffer(ref) && typeof (ref as { refId?: unknown }).refId === 'string';
}

function intersect(a: DeviceRect, b: DeviceRect): DeviceRect {
  const x0 = Math.max(a.x0, b.x0);
  const y0 = Math.max(a.y0, b.y0);
  return { x0, y0, x1: Math.max(x0, Math.min(a.x1, b.x1)), y1: Math.max(y0, Math.min(a.y1, b.y1)) };
}

/** Заливает прямоугольник (device px кадра) в карте исключений области. */
function markRect(mask: Uint8Array, region: DeviceRect, r: DeviceRect, value: number): void {
  const w = region.x1 - region.x0;
  const c = intersect(region, r);
  for (let y = c.y0; y < c.y1; y++) {
    mask.fill(
      value,
      (y - region.y0) * w + (c.x0 - region.x0),
      (y - region.y0) * w + (c.x1 - region.x0),
    );
  }
}

/** Перцентиль отсортированного массива (ближайший ранг). */
function percentile(sorted: Float64Array, p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0;
}

/**
 * Расстояния от граничных точек `edges` до их пар на другой картинке, CSS px (отсортированы).
 * `sqDist` — квадрат расстояния в device px для каждой граничной точки. Точки из `skip`
 * (пояс у масок) в счёт не идут, но как цели для другой картинки остаются.
 */
function distances(
  edges: Uint8Array,
  sqDist: Float64Array,
  cap: number,
  skip: Uint8Array | undefined,
): { sorted: Float64Array; count: number } {
  let count = 0;
  for (let p = 0; p < edges.length; p++) if (edges[p] && !skip?.[p]) count++;
  const out = new Float64Array(count);
  let i = 0;
  for (let p = 0; p < edges.length; p++) {
    if (!edges[p] || skip?.[p]) continue;
    out[i++] = Math.min(Math.sqrt(sqDist[p] ?? Number.POSITIVE_INFINITY) / DPR, cap);
  }
  out.sort();
  return { sorted: out, count };
}

/**
 * Пояс шириной `tolCss` вокруг исключённых пикселей (маски и всё вне compareOnly). Край
 * элемента, который идёт вдоль границы маски, при сдвиге на 1 device px попадает в маску
 * на одной картинке и остаётся снаружи на другой. Такая точка «без пары» ничего не говорит
 * о расхождении вёрстки, но раздувает p95: у 9294 маска бренда кончается на 64,67, а поиск
 * начинается на 65 — reverse p95 выходил ≈ 60 px. Поэтому точки пояса не считаем в обе стороны.
 */
function maskBand(mask: Uint8Array, w: number, h: number, tolCss: number): Uint8Array | undefined {
  if (!mask.includes(1)) return undefined;
  const toMask = squaredDistanceToEdges(mask, w, h);
  const bandSq = (tolCss * DPR) ** 2;
  const band = new Uint8Array(w * h);
  for (let p = 0; p < band.length; p++) {
    if (!mask[p] && (toMask[p] ?? Number.POSITIVE_INFINITY) <= bandSq) band[p] = 1;
  }
  return band;
}

/** Цветовая метрика по пикселям вне масок и вдали от границ (см. ColorMetrics). */
function colorMetrics(
  ref: RGBAImage,
  actual: RGBAImage,
  mask: Uint8Array,
  refEdges: Uint8Array,
  actualEdges: Uint8Array,
  w: number,
  h: number,
): ColorMetrics {
  const both = new Uint8Array(w * h);
  for (let p = 0; p < both.length; p++) both[p] = refEdges[p] || actualEdges[p] ? 1 : 0;
  const nearSq = DPR ** 2; // 1 CSS px
  const toEdge = squaredDistanceToEdges(both, w, h);
  const histogram = new Float64Array(256);
  let pixels = 0;
  let sum = 0;
  let max = 0;
  for (let p = 0; p < w * h; p++) {
    if (mask[p] || (toEdge[p] ?? Number.POSITIVE_INFINITY) <= nearSq) continue;
    const i = p * 4;
    const delta = Math.max(
      Math.abs((ref.data[i] ?? 0) - (actual.data[i] ?? 0)),
      Math.abs((ref.data[i + 1] ?? 0) - (actual.data[i + 1] ?? 0)),
      Math.abs((ref.data[i + 2] ?? 0) - (actual.data[i + 2] ?? 0)),
    );
    histogram[delta] = (histogram[delta] ?? 0) + 1;
    pixels++;
    sum += delta;
    if (delta > max) max = delta;
  }
  const rank = (q: number) => {
    const target = Math.ceil(q * pixels);
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v] ?? 0;
      if (seen >= target) return v;
    }
    return max;
  };
  return {
    pixels,
    mean: pixels ? sum / pixels : 0,
    p95: pixels ? rank(0.95) : 0,
    p99: pixels ? rank(0.99) : 0,
    max,
  };
}

function summarize(sorted: Float64Array, tolCss: number) {
  if (sorted.length === 0) return { mean: 0, p95: 0, max: 0, within: 1 };
  let sum = 0;
  let within = 0;
  for (const d of sorted) {
    sum += d;
    if (d <= tolCss + 1e-9) within++;
  }
  return {
    mean: sum / sorted.length,
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? 0,
    within: within / sorted.length,
  };
}

/** Диагональная штриховка исключённых пикселей (маски видны на всех картинках). */
function hatch(img: RGBAImage, mask: Uint8Array): void {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = y * img.width + x;
      if (!mask[p] || (x + y) % 12 >= 3) continue;
      img.data.set([255, 0, 255, 255], p * 4);
    }
  }
}

function blend(a: RGBAImage, b: RGBAImage): RGBAImage {
  const out = createImage(a.width, a.height);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = ((a.data[i] ?? 0) + (b.data[i] ?? 0)) >> 1;
    out.data[i + 1] = ((a.data[i + 1] ?? 0) + (b.data[i + 1] ?? 0)) >> 1;
    out.data[i + 2] = ((a.data[i + 2] ?? 0) + (b.data[i + 2] ?? 0)) >> 1;
    out.data[i + 3] = 255;
  }
  return out;
}

function sideBySide(images: RGBAImage[], gap = 12): RGBAImage {
  const height = Math.max(...images.map((i) => i.height));
  const width = images.reduce((s, i) => s + i.width, 0) + gap * (images.length - 1);
  const out = createImage(width, height, [40, 40, 48, 255]);
  let left = 0;
  for (const img of images) {
    for (let y = 0; y < img.height; y++) {
      out.data.set(
        img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4),
        (y * width + left) * 4,
      );
    }
    left += img.width + gap;
  }
  return out;
}

/**
 * Сравнивает снимок с эталоном. `actual` — кадр в координатах эталона (снимок Playwright
 * всей страницы @3x) или уже вырезанная область: если его размер совпадает с `region`
 * (±1 device px) и отличается от кадра эталона, он считается вырезкой этой области.
 * Кадры разной высоты (718 и 718,67 CSS px) сравниваются по пересечению — см. result.region.
 */
export async function compareImages(
  actualInput: RGBAImage | Buffer,
  refInput: RefInput,
  opts: CompareOptions = {},
): Promise<CompareResult> {
  const actual = toImage(actualInput);
  const refId = isRefId(refInput) ? refInput.refId : undefined;
  const ref = refId ? await loadRef(refId) : toImage(refInput as RGBAImage | Buffer);
  const entry = refId ? getRefEntry(refId) : undefined;
  const useManifest = opts.useManifestMasks ?? refId !== undefined;
  const tolCss = opts.tolCss ?? 2;

  // Область в device px кадра эталона и смещение снимка относительно неё.
  const frame: DeviceRect = { x0: 0, y0: 0, x1: ref.width, y1: ref.height };
  let region = opts.region ? rectToDevice(opts.region, ref.width, ref.height) : frame;
  const rw = region.x1 - region.x0;
  const rh = region.y1 - region.y0;
  const sameAsFrame =
    Math.abs(actual.width - ref.width) <= 1 && Math.abs(actual.height - ref.height) <= 1;
  const isRegionCrop =
    !sameAsFrame && Math.abs(actual.width - rw) <= 1 && Math.abs(actual.height - rh) <= 1;
  let ax = 0;
  let ay = 0;
  if (isRegionCrop) {
    ax = region.x0;
    ay = region.y0;
    region = {
      ...region,
      x1: region.x0 + Math.min(rw, actual.width),
      y1: region.y0 + Math.min(rh, actual.height),
    };
  } else {
    region = intersect(region, { x0: 0, y0: 0, x1: actual.width, y1: actual.height });
  }
  const w = region.x1 - region.x0;
  const h = region.y1 - region.y0;
  if (w <= 0 || h <= 0) {
    throw new Error(
      `Пустая область сравнения: эталон ${ref.width}×${ref.height}, снимок ${actual.width}×${actual.height}`,
    );
  }

  const refCrop = cropDevice(ref, region);
  const actualCrop = cropDevice(actual, {
    x0: region.x0 - ax,
    y0: region.y0 - ay,
    x1: region.x1 - ax,
    y1: region.y1 - ay,
  });

  // Карта исключений: маски + всё вне compareOnly.
  const mask = new Uint8Array(w * h);
  const masks = [...(opts.masks ?? []), ...(useManifest && entry ? entry.masks : [])];
  const only = [
    ...(opts.compareOnly ?? []),
    ...(useManifest && entry?.compareOnly ? entry.compareOnly : []),
  ];
  if (only.length) {
    mask.fill(1);
    for (const r of only) markRect(mask, region, rectToDevice(r, ref.width, ref.height), 0);
  }
  for (const r of masks) markRect(mask, region, rectToDevice(r, ref.width, ref.height, 'outer'), 1);
  let masked = 0;
  for (const m of mask) masked += m;

  // pixelmatch: в масках снимок получает пиксели эталона — там разницы нет по построению.
  const actualForDiff = new Uint8Array(actualCrop.data);
  for (let p = 0; p < mask.length; p++) {
    if (mask[p]) actualForDiff.set(refCrop.data.subarray(p * 4, p * 4 + 4), p * 4);
  }
  const diffImg = createImage(w, h);
  const diffPixels = pixelmatch(refCrop.data, actualForDiff, diffImg.data, w, h, {
    threshold: opts.threshold ?? DEFAULT_DIFF_THRESHOLD,
    includeAA: false,
  });
  const comparedPixels = w * h - masked;

  // Границы и расстояния между ними.
  const edgeThreshold = opts.edgeThreshold ?? DEFAULT_EDGE_THRESHOLD;
  const refOriented = detectOrientedEdges(refCrop, edgeThreshold, mask);
  const actualOriented = detectOrientedEdges(actualCrop, edgeThreshold, mask);
  const refEdges = refOriented.edges;
  const actualEdges = actualOriented.edges;
  // Пара — ближайшая граница того же направления и полярности (см. edges.ts).
  const fwdSq = squaredDistanceToOrientedEdges(refOriented, actualOriented, w, h);
  const revSq = squaredDistanceToOrientedEdges(actualOriented, refOriented, w, h);
  const cap = Math.hypot(w, h) / DPR;
  const band = maskBand(mask, w, h, tolCss);
  const fwd = distances(refEdges, fwdSq, cap, band);
  const rev = distances(actualEdges, revSq, cap, band);
  const f = summarize(fwd.sorted, tolCss);
  const r = summarize(rev.sorted, tolCss);
  const color = colorMetrics(refCrop, actualCrop, mask, refEdges, actualEdges, w, h);

  const result: CompareResult = {
    region: deviceToCss(region),
    diffPixels,
    comparedPixels,
    diffRatio: comparedPixels ? diffPixels / comparedPixels : 0,
    edge: {
      refEdges: fwd.count,
      actualEdges: rev.count,
      meanCss: f.mean,
      p95Css: f.p95,
      maxCss: f.max,
      withinTolRatio: f.within,
      reverseP95Css: r.p95,
      reverseWithinTolRatio: r.within,
    },
    color,
    files: { overlay: '', diff: '', edges: '', sideBySide: '', actual: '', ref: '' },
  };

  if (opts.outDir) {
    const dir = resolve(opts.outDir);
    mkdirSync(dir, { recursive: true });
    const name = opts.name ?? 'compare';
    const tolSq = (tolCss * DPR) ** 2;
    const edgesImg = createImage(w, h, [11, 13, 18, 255]);
    for (let p = 0; p < w * h; p++) {
      let color: number[] | undefined;
      if (actualEdges[p]) color = (revSq[p] ?? 0) <= tolSq ? [255, 255, 255] : [0, 210, 255];
      if (refEdges[p]) color = (fwdSq[p] ?? 0) <= tolSq ? [255, 255, 255] : [255, 64, 64];
      // Пояс у масок в метрику не идёт — серым.
      if (color && band?.[p]) color = [110, 110, 120];
      if (color) edgesImg.data.set([...color, 255], p * 4);
    }
    const overlay = blend(refCrop, actualCrop);
    for (const img of [overlay, diffImg, edgesImg]) hatch(img, mask);
    const images = {
      overlay,
      diff: diffImg,
      edges: edgesImg,
      sideBySide: sideBySide([refCrop, actualCrop, diffImg]),
      actual: actualCrop,
      ref: refCrop,
    };
    const suffix: Record<keyof typeof images, string> = {
      overlay: 'overlay',
      diff: 'diff',
      edges: 'edges',
      sideBySide: 'side-by-side',
      actual: 'actual',
      ref: 'ref',
    };
    await Promise.all(
      (Object.keys(images) as Array<keyof typeof images>).map(async (key) => {
        const path = resolve(dir, `${name}.${suffix[key]}.png`);
        await writeFile(path, encodePng(images[key]));
        result.files[key] = path;
      }),
    );
  }
  return result;
}
