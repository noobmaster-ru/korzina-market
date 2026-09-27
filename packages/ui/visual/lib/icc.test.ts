// @vitest-environment node
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { channelDistance, parseHex, type Rgb, toHex } from './color.ts';
import { createSrgbConverter, parseMatrixShaperIcc } from './icc.ts';
import { sourcePath } from './paths.ts';

/** Минимальный матричный ICC v4: rXYZ/gXYZ/bXYZ + параметрические TRC (функция 3). */
function buildIcc(colorants: [number[], number[], number[]], trc: number[]): Buffer {
  const xyz = (v: number[]) => {
    const b = Buffer.alloc(20);
    b.write('XYZ ', 0, 'latin1');
    for (const [i, c] of v.entries()) b.writeInt32BE(Math.round(c * 65536), 8 + 4 * i);
    return b;
  };
  const para = Buffer.alloc(12 + 4 * trc.length);
  para.write('para', 0, 'latin1');
  para.writeUInt16BE(3, 8);
  for (const [i, c] of trc.entries()) para.writeInt32BE(Math.round(c * 65536), 12 + 4 * i);
  const tags: Array<[string, Buffer]> = [
    ['rXYZ', xyz(colorants[0])],
    ['gXYZ', xyz(colorants[1])],
    ['bXYZ', xyz(colorants[2])],
    ['rTRC', para],
    ['gTRC', para],
    ['bTRC', para],
  ];
  const header = Buffer.alloc(132 + tags.length * 12);
  header.write('RGB ', 16, 'latin1');
  header.write('XYZ ', 20, 'latin1');
  header.write('acsp', 36, 'latin1');
  header.writeUInt32BE(tags.length, 128);
  const bodies: Buffer[] = [];
  let offset = header.length;
  tags.forEach(([sig, body], i) => {
    header.write(sig, 132 + i * 12, 'latin1');
    header.writeUInt32BE(offset, 132 + i * 12 + 4);
    header.writeUInt32BE(body.length, 132 + i * 12 + 8);
    bodies.push(body);
    offset += body.length;
  });
  return Buffer.concat([header, ...bodies]);
}

const SRGB_TRC = [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045];
/** Колоранты Display P3 (D50) — как во встроенном профиле скриншотов iPhone. */
const P3 = buildIcc(
  [
    [0.5151214599609375, 0.2411956787109375, -0.0010528564453125],
    [0.2919769287109375, 0.6922454833984375, 0.0418853759765625],
    [0.1571044921875, 0.0665740966796875, 0.7840728759765625],
  ],
  SRGB_TRC,
);
const SRGB = buildIcc(
  [
    [0.4360747, 0.2225045, 0.0139322],
    [0.3850649, 0.7168786, 0.0971045],
    [0.1430804, 0.0606169, 0.7141733],
  ],
  SRGB_TRC,
);

function convert16(profile: Buffer, codes: number[][]): string[] {
  const out = createSrgbConverter(parseMatrixShaperIcc(profile), 16)(
    Uint16Array.from(codes.flat()),
    codes.length,
  );
  return codes.map((_, i) => toHex([out[i * 4], out[i * 4 + 1], out[i * 4 + 2]] as Rgb));
}

describe('P3 → sRGB по ICC', () => {
  it('sRGB-профиль → sRGB: тождество (±1 уровень от квантования s15.16)', () => {
    const codes: number[] = [];
    for (let v = 0; v < 256; v += 5) codes.push(v, 255 - v, (v * 7) % 256);
    const out = createSrgbConverter(parseMatrixShaperIcc(SRGB), 8)(
      Uint8Array.from(codes),
      codes.length / 3,
    );
    for (let i = 0; i < codes.length / 3; i++) {
      const got: Rgb = [out[i * 4] ?? 0, out[i * 4 + 1] ?? 0, out[i * 4 + 2] ?? 0];
      const want: Rgb = [codes[i * 3] ?? 0, codes[i * 3 + 1] ?? 0, codes[i * 3 + 2] ?? 0];
      expect(channelDistance(got, want)).toBeLessThanOrEqual(1);
    }
  });

  it('белый, чёрный и отсечение вне охвата sRGB', () => {
    expect(
      convert16(P3, [
        [65535, 65535, 65535],
        [0, 0, 0],
        [65535, 0, 0],
        [0, 65535, 0],
      ]),
    ).toEqual(['#FFFFFF', '#000000', '#FF0000', '#00FF00']);
  });

  it('16-битные коды скриншота 9294 дают цвета §12.1 (как ColorSync, ±1)', () => {
    // Коды сняты из IMG_9294.PNG (P3, 16 бит) в точках VERIFY_POINTS скрипта prepare-refs.
    const cases: Array<[number[], string]> = [
      [[43167, 64703, 39071], '#8CFF8C'], // tg-header
      [[14584, 32336, 62271], '#0A80FB'], // brand-blue: sharp.withIccProfile даёт #0680FB
      [[8720, 10704, 13576], '#202A36'], // important-bg
      [[64735, 61695, 32704], '#FEF06B'], // important-fg
      [[65151, 64031, 54207], '#FEF9CF'], // начало gradient-notice
    ];
    const got = convert16(
      P3,
      cases.map(([c]) => c),
    );
    cases.forEach(([, want], i) => {
      expect(channelDistance(parseHex(got[i] ?? ''), parseHex(want))).toBeLessThanOrEqual(1);
    });
  });

  it('встроенный профиль скриншотов разбирается как матричный Display P3', async () => {
    const { icc } = await sharp(sourcePath('9294')).metadata();
    expect(icc).toBeDefined();
    const profile = parseMatrixShaperIcc(icc as Buffer);
    expect(profile.description).toBe('Display P3');
    expect(profile.matrix[0]).toBeCloseTo(0.5151, 4);
    expect(profile.trc[0](0.5)).toBeCloseTo(0.214, 3);
    // 9303 и 9320 — без профиля (§12.0).
    expect((await sharp(sourcePath('9303')).metadata()).icc).toBeUndefined();
    expect((await sharp(sourcePath('9320')).metadata()).icc).toBeUndefined();
  });

  it('не матричный профиль — понятная ошибка', () => {
    expect(() => parseMatrixShaperIcc(Buffer.alloc(200))).toThrow(/acsp/);
  });
});
