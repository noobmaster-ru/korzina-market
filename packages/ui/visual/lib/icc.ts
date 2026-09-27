// Перевод скриншотов iPhone из Display P3 в sRGB по встроенному ICC-профилю (PLAN §12.0).
//
// Почему не средствами sharp. Проверено на sharp 0.35.4 / libvips 8.18.6 / lcms 2.19.1
// против ColorSync (`sips --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc"`),
// 1170×2532, все каналы всех пикселей:
//   - `sharp(f)` без опций не конвертирует вовсе: для 16-битного PNG «рабочий» профиль —
//     встроенный в libvips `p3`, результат остаётся в P3 (расхождение до 63 уровней);
//   - `.toColourspace('srgb')`, `.pipelineColorspace('rgb16')` — то же самое;
//   - `.withIccProfile('srgb')` (8 бит) — до 5 уровней: brand-blue #0A80FB выходит #0680FB;
//   - то же с 16-битным выходом (`toColourspace('rgb16')`) и даже с системным матричным
//     sRGB-профилем вместо встроенного — до 9 уровней: переход идёт через `p3` libvips
//     с перцептивным намерением, светлые цвета сжимаются (255 → 253, #8CFF8C → #8BFD8C).
// Поэтому преобразование считаем сами: профиль скриншотов — матричный (rXYZ/gXYZ/bXYZ +
// параметрические TRC), для него относительное колориметрическое намерение — это точная
// формула: TRC⁻¹ → матрица в PCS (XYZ D50) → обратная матрица sRGB → отсечение [0, 1] →
// кривая sRGB (IEC 61966-2-1). Вход — 16 бит без потерь. Итог против ColorSync: не больше
// 1 уровня на канал, ≈95 % каналов совпадают точно (`pnpm --filter @tema/ui refs -- --verify`).

/** Кривая тона канала: код [0, 1] → линейное значение. */
type Trc = (x: number) => number;

export interface MatrixShaperProfile {
  /** Колоранты в PCS (XYZ D50) по строкам: [Xr Xg Xb; Yr Yg Yb; Zr Zg Zb]. */
  matrix: number[];
  trc: [Trc, Trc, Trc];
  /** Название из тега desc (для отчёта). */
  description: string;
}

/**
 * Колоранты sRGB IEC 61966-2.1, приведённые к D50 (как в ICC-профиле sRGB, которым
 * пользуются ColorSync и lcms), по строкам.
 */
const SRGB_D50 = [
  0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733,
];

function tagTable(buf: Buffer): Map<string, { offset: number; size: number }> {
  if (buf.length < 132 || buf.toString('latin1', 36, 40) !== 'acsp') {
    throw new Error('ICC: нет сигнатуры acsp — это не ICC-профиль');
  }
  const count = buf.readUInt32BE(128);
  const tags = new Map<string, { offset: number; size: number }>();
  for (let i = 0; i < count; i++) {
    const o = 132 + i * 12;
    tags.set(buf.toString('latin1', o, o + 4), {
      offset: buf.readUInt32BE(o + 4),
      size: buf.readUInt32BE(o + 8),
    });
  }
  return tags;
}

function s15f16(buf: Buffer, o: number): number {
  return buf.readInt32BE(o) / 65536;
}

function readXyz(buf: Buffer, tags: ReturnType<typeof tagTable>, sig: string): number[] {
  const tag = tags.get(sig);
  if (!tag || buf.toString('latin1', tag.offset, tag.offset + 4) !== 'XYZ ') {
    throw new Error(`ICC: нет тега ${sig} типа XYZ — профиль не матричный`);
  }
  const o = tag.offset + 8;
  return [s15f16(buf, o), s15f16(buf, o + 4), s15f16(buf, o + 8)];
}

/** Тип `para` (функции 0–4, ICC.1:2010 §10.18) или `curv` (§10.6). */
function readTrc(buf: Buffer, tags: ReturnType<typeof tagTable>, sig: string): Trc {
  const tag = tags.get(sig);
  if (!tag) throw new Error(`ICC: нет тега ${sig}`);
  const o = tag.offset;
  const type = buf.toString('latin1', o, o + 4);
  if (type === 'para') {
    const fn = buf.readUInt16BE(o + 8);
    const n = [1, 3, 4, 5, 7][fn];
    if (n === undefined) throw new Error(`ICC: неизвестная параметрическая функция ${fn}`);
    const [g = 1, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: n }, (_, k) =>
      s15f16(buf, o + 12 + 4 * k),
    );
    const pow = (v: number) => (v > 0 ? v ** g : 0);
    switch (fn) {
      case 0:
        return (x) => pow(x);
      case 1:
        return (x) => (x >= -b / a ? pow(a * x + b) : 0);
      case 2:
        return (x) => (x >= -b / a ? pow(a * x + b) + c : c);
      case 3:
        return (x) => (x >= d ? pow(a * x + b) : c * x);
      default:
        return (x) => (x >= d ? pow(a * x + b) + e : c * x + f);
    }
  }
  if (type === 'curv') {
    const count = buf.readUInt32BE(o + 8);
    if (count === 0) return (x) => x;
    if (count === 1) {
      const gamma = buf.readUInt16BE(o + 12) / 256;
      return (x) => x ** gamma;
    }
    const table = Array.from({ length: count }, (_, k) => buf.readUInt16BE(o + 12 + 2 * k) / 65535);
    return (x) => {
      const p = Math.min(Math.max(x, 0), 1) * (count - 1);
      const i = Math.min(Math.floor(p), count - 2);
      const lo = table[i] ?? 0;
      return lo + ((table[i + 1] ?? lo) - lo) * (p - i);
    };
  }
  throw new Error(`ICC: тег ${sig} типа «${type}» не поддержан`);
}

function readDescription(buf: Buffer, tags: ReturnType<typeof tagTable>): string {
  const tag = tags.get('desc');
  if (!tag) return '';
  const o = tag.offset;
  const type = buf.toString('latin1', o, o + 4);
  if (type === 'mluc') {
    // Первая запись: длина и смещение строки UTF-16BE от начала тега.
    const len = buf.readUInt32BE(o + 20);
    const off = buf.readUInt32BE(o + 24);
    const bytes = buf.subarray(o + off, o + off + len);
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes.readUInt16BE(i));
    return s;
  }
  if (type === 'desc') {
    const len = buf.readUInt32BE(o + 8);
    return buf.toString('latin1', o + 12, o + 12 + len).replace(/\0+$/, '');
  }
  return '';
}

/** Разбирает матричный RGB-профиль (Display P3, sRGB, Adobe RGB …). */
export function parseMatrixShaperIcc(buf: Buffer): MatrixShaperProfile {
  const tags = tagTable(buf);
  if (buf.toString('latin1', 16, 20) !== 'RGB ') throw new Error('ICC: профиль не RGB');
  if (buf.toString('latin1', 20, 24) !== 'XYZ ') throw new Error('ICC: PCS не XYZ');
  const r = readXyz(buf, tags, 'rXYZ');
  const g = readXyz(buf, tags, 'gXYZ');
  const b = readXyz(buf, tags, 'bXYZ');
  return {
    matrix: [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]] as number[],
    trc: [readTrc(buf, tags, 'rTRC'), readTrc(buf, tags, 'gTRC'), readTrc(buf, tags, 'bTRC')],
    description: readDescription(buf, tags),
  };
}

function invert3(m: readonly number[]): number[] {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    C / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ];
}

function multiply3(x: readonly number[], y: readonly number[]): number[] {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(
        (x[r * 3] ?? 0) * (y[c] ?? 0) +
          (x[r * 3 + 1] ?? 0) * (y[3 + c] ?? 0) +
          (x[r * 3 + 2] ?? 0) * (y[6 + c] ?? 0),
      );
    }
  }
  return out;
}

/** Линейное sRGB [0, 1] → код (IEC 61966-2-1). */
export function srgbEncode(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

/**
 * Готовит преобразование «профиль → sRGB 8 бит» для кодов разрядности `bits` (8 или 16).
 * Возвращает функцию, которая переводит упакованные RGB-коды (3 канала) в RGBA.
 */
export function createSrgbConverter(
  profile: MatrixShaperProfile,
  bits: 8 | 16,
): (rgb: Uint8Array | Uint16Array, pixels: number) => Uint8Array {
  const max = 2 ** bits - 1;
  const luts = profile.trc.map((trc) => {
    const lut = new Float64Array(max + 1);
    for (let i = 0; i <= max; i++) lut[i] = trc(i / max);
    return lut;
  });
  const [lr = new Float64Array(), lg = lr, lb = lr] = luts;
  const [m0 = 0, m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0, m6 = 0, m7 = 0, m8 = 0] = multiply3(
    invert3(SRGB_D50),
    profile.matrix,
  );
  const encode = (v: number) => Math.round(srgbEncode(v < 0 ? 0 : v > 1 ? 1 : v) * 255);
  return (rgb, pixels) => {
    const out = new Uint8Array(pixels * 4);
    for (let p = 0; p < pixels; p++) {
      const r = lr[rgb[p * 3] ?? 0] ?? 0;
      const g = lg[rgb[p * 3 + 1] ?? 0] ?? 0;
      const b = lb[rgb[p * 3 + 2] ?? 0] ?? 0;
      out[p * 4] = encode(m0 * r + m1 * g + m2 * b);
      out[p * 4 + 1] = encode(m3 * r + m4 * g + m5 * b);
      out[p * 4 + 2] = encode(m6 * r + m7 * g + m8 * b);
      out[p * 4 + 3] = 255;
    }
    return out;
  };
}
