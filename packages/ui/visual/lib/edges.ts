// Карты границ и расстояния между ними — метрика «оверлей расходится не больше чем на 1–2 px»
// (критерий этапа 2, PLAN §18 п.3). Пиксельный diff на это не отвечает: сдвиг текста на 1 px
// даёт тысячи «разных» пикселей, а на сколько он сдвинут — не говорит.
//
// Границы — Собель по яркости с подавлением немаксимумов (тонкие, как у Canny, линии
// в 1 device px), порог по модулю градиента. Расстояние до ближайшей границы — точное
// евклидово преобразование расстояний Фельценшвальба — Хуттенлохера (O(n), два прохода).
//
// Пара ищется только среди границ того же направления и той же полярности (переход
// «светлое → тёмное» в ту же сторону, ±1 сектор по 22,5°). Без этого фото и текстуры
// (на 9301 — 280 тыс. граничных точек) почти везде дают случайную соседнюю границу ближе
// 1–2 px, и сдвиг карточки товара на 3 CSS px проходил критерий.
import type { RGBAImage } from './types.ts';

/** Порог модуля Собеля по умолчанию: резкая граница с перепадом яркости ≈ 7–8 уровней. */
export const DEFAULT_EDGE_THRESHOLD = 30;

/** Секторы направления градиента по полному кругу (с полярностью): 16 × 22,5°. */
export const ORIENTATION_BINS = 16;

/** Граница «того же направления» — свой сектор и соседние: расхождение ≤ 33,75°. */
const BIN_TOLERANCE = 1;

/** Яркость Rec. 601 в [0, 255]. */
export function luminance(img: RGBAImage): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  const d = img.data;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    out[p] = 0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0);
  }
  return out;
}

/** Граничные точки и сектор направления градиента у каждой (0…15, остальным — 0). */
export interface OrientedEdges {
  edges: Uint8Array;
  bin: Uint8Array;
}

/**
 * Карта границ с направлениями: 1 — граничный пиксель. `exclude` (1 — исключён) убирает
 * границы в масках; рамка в 1 px по краю картинки границ не содержит (там Собель не определён).
 */
export function detectOrientedEdges(
  img: RGBAImage,
  threshold = DEFAULT_EDGE_THRESHOLD,
  exclude?: Uint8Array,
): OrientedEdges {
  const { width: w, height: h } = img;
  const lum = luminance(img);
  const mag = new Float32Array(w * h);
  // Направление для подавления немаксимумов (без полярности, 4 сектора) и полный сектор.
  const dir = new Uint8Array(w * h);
  const full = new Uint8Array(w * h);
  const at = (x: number, y: number) => lum[y * w + x] ?? 0;
  const sector = 360 / ORIENTATION_BINS;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);
      const gx = tr + 2 * r + br - tl - 2 * l - bl;
      const gy = bl + 2 * b + br - tl - 2 * t - tr;
      const p = y * w + x;
      mag[p] = Math.hypot(gx, gy);
      const angle = (Math.atan2(gy, gx) * 180) / Math.PI; // (−180, 180], y вниз
      const a360 = angle < 0 ? angle + 360 : angle;
      full[p] = Math.floor(((a360 + sector / 2) % 360) / sector);
      // Для подавления немаксимумов — 0°, 45°, 90°, 135°.
      const a = a360 >= 180 ? a360 - 180 : a360;
      dir[p] = a < 22.5 || a >= 157.5 ? 0 : a < 67.5 ? 1 : a < 112.5 ? 2 : 3;
    }
  }
  const edges = new Uint8Array(w * h);
  const bin = new Uint8Array(w * h);
  // Соседи вдоль градиента: [dx, dy] для 0°, 45°, 90°, 135° (y вниз).
  const offsets = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ] as const;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const m = mag[p] ?? 0;
      if (m < threshold || exclude?.[p]) continue;
      const [dx, dy] = offsets[dir[p] ?? 0] ?? [1, 0];
      const ahead = mag[(y + dy) * w + x + dx] ?? 0;
      const behind = mag[(y - dy) * w + x - dx] ?? 0;
      // Строго больше с одной стороны и не меньше с другой: на плато — одна линия, не две.
      if (m > ahead && m >= behind) {
        edges[p] = 1;
        bin[p] = full[p] ?? 0;
      }
    }
  }
  return { edges, bin };
}

/** Карта границ без направлений (1 — граничный пиксель). */
export function detectEdges(
  img: RGBAImage,
  threshold = DEFAULT_EDGE_THRESHOLD,
  exclude?: Uint8Array,
): Uint8Array {
  return detectOrientedEdges(img, threshold, exclude).edges;
}

/** «Бесконечность» для EDT: конечная, чтобы арифметика парабол не давала NaN (как в статье). */
const FAR = 1e20;

interface EdtBuffers {
  d: Float64Array;
  v: Int32Array;
  z: Float64Array;
  g: Float64Array;
}

function edtBuffers(n: number): EdtBuffers {
  return {
    d: new Float64Array(n),
    v: new Int32Array(n),
    z: new Float64Array(n + 1),
    g: new Float64Array(n),
  };
}

/** Одномерное квадратичное EDT (Felzenszwalb, Huttenlocher, 2012) на месте, шаг `stride`. */
function edt1d(f: Float64Array, start: number, stride: number, n: number, buf: EdtBuffers): void {
  const { d, v, z, g } = buf;
  for (let q = 0; q < n; q++) g[q] = f[start + q * stride] as number;
  // Нижняя огибающая парабол: v — вершины, z — границы их участков.
  let k = 0;
  v[0] = 0;
  z[0] = Number.NEGATIVE_INFINITY;
  z[1] = Number.POSITIVE_INFINITY;
  for (let q = 1; q < n; q++) {
    const gq = (g[q] as number) + q * q;
    let vk = v[k] as number;
    let s = (gq - ((g[vk] as number) + vk * vk)) / (2 * q - 2 * vk);
    while (s <= (z[k] as number)) {
      k--;
      vk = v[k] as number;
      s = (gq - ((g[vk] as number) + vk * vk)) / (2 * q - 2 * vk);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Number.POSITIVE_INFINITY;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while ((z[k + 1] as number) < q) k++;
    const vk = v[k] as number;
    d[q] = (q - vk) * (q - vk) + (g[vk] as number);
  }
  for (let q = 0; q < n; q++) f[start + q * stride] = d[q] as number;
}

/**
 * EDT на месте: на входе `f` — 0 в граничных пикселях и FAR в остальных, на выходе — квадрат
 * расстояния (device px²). Столбцы без единой границы пропускаются: они остаются FAR.
 */
function edt2d(f: Float64Array, w: number, h: number, buf: EdtBuffers, columns?: Uint8Array): void {
  for (let x = 0; x < w; x++) if (!columns || columns[x]) edt1d(f, x, w, h, buf);
  for (let y = 0; y < h; y++) edt1d(f, y * w, 1, w, buf);
}

/** «Нет границы» (FAR) → +∞, чтобы потребитель не путал его с большим расстоянием. */
function toInfinity(f: Float64Array): void {
  for (let p = 0; p < f.length; p++) {
    if ((f[p] as number) >= FAR / 2) f[p] = Number.POSITIVE_INFINITY;
  }
}

/**
 * Квадрат евклидова расстояния (device px²) от каждого пикселя до ближайшей границы.
 * Если границ нет вовсе — везде +∞.
 */
export function squaredDistanceToEdges(edges: Uint8Array, w: number, h: number): Float64Array {
  const f = new Float64Array(w * h);
  for (let p = 0; p < f.length; p++) f[p] = edges[p] ? 0 : FAR;
  edt2d(f, w, h, edtBuffers(Math.max(w, h)));
  toInfinity(f);
  return f;
}

/** Индексы граничных пикселей по секторам. */
function pointsByBin(oriented: OrientedEdges): Int32Array[] {
  const counts = new Int32Array(ORIENTATION_BINS);
  const { edges, bin } = oriented;
  for (let p = 0; p < edges.length; p++) {
    if (!edges[p]) continue;
    const b = bin[p] as number;
    counts[b] = (counts[b] as number) + 1;
  }
  const lists = Array.from(counts, (count) => new Int32Array(count));
  const fill = new Int32Array(ORIENTATION_BINS);
  for (let p = 0; p < edges.length; p++) {
    if (!edges[p]) continue;
    const b = bin[p] as number;
    const i = fill[b] as number;
    (lists[b] as Int32Array)[i] = p;
    fill[b] = i + 1;
  }
  return lists;
}

/**
 * Для каждой граничной точки `from` — квадрат расстояния (device px²) до ближайшей границы
 * `to` того же направления и полярности (±1 сектор). В остальных пикселях — +∞.
 * Одно EDT на сектор в общем буфере: память — одна карта расстояний за раз.
 */
export function squaredDistanceToOrientedEdges(
  from: OrientedEdges,
  to: OrientedEdges,
  w: number,
  h: number,
): Float64Array {
  const out = new Float64Array(w * h).fill(Number.POSITIVE_INFINITY);
  const fromBins = pointsByBin(from);
  const toBins = pointsByBin(to);
  const f = new Float64Array(w * h);
  const columns = new Uint8Array(w);
  const buf = edtBuffers(Math.max(w, h));
  for (let b = 0; b < ORIENTATION_BINS; b++) {
    const sources = fromBins[b] as Int32Array;
    if (sources.length === 0) continue;
    f.fill(FAR);
    columns.fill(0);
    let any = false;
    for (let db = -BIN_TOLERANCE; db <= BIN_TOLERANCE; db++) {
      const targets = toBins[(b + db + ORIENTATION_BINS) % ORIENTATION_BINS] as Int32Array;
      for (const p of targets) {
        f[p] = 0;
        columns[p % w] = 1;
        any = true;
      }
    }
    if (!any) continue;
    edt2d(f, w, h, buf, columns);
    for (const p of sources) out[p] = f[p] as number;
  }
  toInfinity(out);
  return out;
}
