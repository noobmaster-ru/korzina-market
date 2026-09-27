// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { channelDistance, parseHex, sampleColor, toHex } from './color.ts';
import { createImage } from './image.ts';

describe('sampleColor', () => {
  // 30×30 CSS px: левая половина #0A80FB, правая #FFFFFF.
  const img = createImage(90, 90, [255, 255, 255, 255]);
  for (let y = 0; y < 90; y++) {
    for (let x = 0; x < 45; x++) img.data.set([10, 128, 251, 255], (y * 90 + x) * 4);
  }

  it('цвет device-пикселя, в который попадает точка CSS px', () => {
    expect(sampleColor(img, 5, 5)).toBe('#0A80FB');
    expect(sampleColor(img, 25, 5)).toBe('#FFFFFF');
    // CSS 14,99 → device 44 (последний синий), CSS 15 → device 45 (первый белый).
    expect(sampleColor(img, 14.99, 5)).toBe('#0A80FB');
    expect(sampleColor(img, 15, 5)).toBe('#FFFFFF');
  });

  it('усредняет квадрат ±r CSS px', () => {
    // device 45 ± 3 → 3 синих и 4 белых столбца.
    const avg = parseHex(sampleColor(img, 15, 15, 1));
    expect(
      channelDistance(avg, [
        (10 * 3 + 255 * 4) / 7,
        (128 * 3 + 255 * 4) / 7,
        (251 * 3 + 255 * 4) / 7,
      ]),
    ).toBeLessThanOrEqual(1);
    // Радиус обрезается по краю картинки.
    expect(sampleColor(img, 0, 0, 2)).toBe('#0A80FB');
  });

  it('точка вне картинки — ошибка', () => {
    expect(() => sampleColor(img, 30, 5)).toThrow(/вне картинки/);
  });
});

describe('hex', () => {
  it('toHex/parseHex — туда и обратно, верхний регистр', () => {
    expect(toHex([140, 255, 140])).toBe('#8CFF8C');
    expect(parseHex('#8cff8c')).toEqual([140, 255, 140]);
    expect(() => parseHex('8CF')).toThrow();
  });
});
