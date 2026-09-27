// @vitest-environment node
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import type { CompareResult } from '../lib/index.ts';
import { cropToFrame } from './capture.ts';
import { DEFAULT_MIN_WITHIN_TOL, DEFAULT_TOL_CSS, FRAME, FRAME_DEVICE } from './shared.ts';
import { storyUrl } from './storybook.ts';
import { criteriaFor, judge, outputDirFor } from './verify.ts';

function png(width: number, height: number, lastRow: [number, number, number]): Buffer {
  const image = new PNG({ width, height });
  image.data.fill(255);
  const start = (height - 1) * width * 4;
  for (let i = start; i < image.data.length; i += 4) {
    image.data[i] = lastRow[0];
    image.data[i + 1] = lastRow[1];
    image.data[i + 2] = lastRow[2];
  }
  return PNG.sync.write(image);
}

function result(
  edge: Partial<CompareResult['edge']>,
  comparedPixels = FRAME_DEVICE.width * FRAME_DEVICE.height,
): CompareResult {
  return {
    region: { x: 0, y: 0, width: FRAME.width, height: FRAME.height },
    diffPixels: 0,
    comparedPixels,
    diffRatio: 0,
    color: { pixels: comparedPixels, mean: 0, p95: 0, p99: 0, max: 0 },
    edge: {
      refEdges: 100,
      actualEdges: 100,
      meanCss: 0.3,
      p95Css: 0.7,
      maxCss: 1.5,
      withinTolRatio: 0.99,
      reverseP95Css: 0.7,
      reverseWithinTolRatio: 0.99,
      ...edge,
    },
    files: { overlay: '', diff: '', edges: '', sideBySide: '', actual: '', ref: '' },
  };
}

describe('кадр', () => {
  it('390×718,67 CSS px = эталон 1170×2156 device px', () => {
    expect(FRAME.width * 3).toBe(FRAME_DEVICE.width);
    expect(FRAME.height * 3).toBeCloseTo(FRAME_DEVICE.height, 9);
  });

  it('cropToFrame отрезает лишний нижний device px вьюпорта 719', () => {
    const frame = cropToFrame(png(1170, 2157, [255, 0, 0]));
    expect([frame.width, frame.height]).toEqual([1170, 2156]);
    expect(frame.data.length).toBe(1170 * 2156 * 4);
    // Красной была только строка 2157 — в кадр она не попала.
    const lastRow = frame.data.subarray((2156 - 1) * 1170 * 4);
    expect(lastRow.every((byte) => byte === 255)).toBe(true);
  });

  it('cropToFrame не принимает снимок не того размера', () => {
    expect(() => cropToFrame(png(1170, 2000, [0, 0, 0]))).toThrow(/ожидался 1170/);
    expect(() => cropToFrame(png(780, 2157, [0, 0, 0]))).toThrow(/deviceScaleFactor 3/);
  });
});

describe('критерий «≤ 1–2 px»', () => {
  it('по умолчанию — допуск 2 px и 95% точек в обе стороны', () => {
    expect(criteriaFor(undefined)).toEqual({
      tolCss: DEFAULT_TOL_CSS,
      minWithinTol: DEFAULT_MIN_WITHIN_TOL,
    });
    expect(criteriaFor({ tolCss: 1, minWithinTol: 0.9 })).toEqual({ tolCss: 1, minWithinTol: 0.9 });
    expect(criteriaFor({ tolCss: 1 }, { tolCss: 3 }).tolCss).toBe(3);
  });

  it('проходит, когда границы совпадают в пределах допуска', () => {
    expect(judge(result({}), criteriaFor(undefined))).toMatchObject({ pass: true, failures: [] });
  });

  it('падает по любой из четырёх метрик и называет её', () => {
    const criteria = criteriaFor(undefined);
    expect(judge(result({ p95Css: 2.4 }), criteria).failures).toEqual([
      'p95 эталон→кадр 2.40 px > 2 px',
    ]);
    expect(judge(result({ reverseP95Css: 3 }), criteria).failures[0]).toMatch(/кадр→эталон/);
    expect(judge(result({ withinTolRatio: 0.9 }), criteria).failures[0]).toMatch(/90\.0% < 95\.0%/);
    // Лишние границы на кадре (например, чужой элемент) ловит обратное направление.
    expect(judge(result({ reverseWithinTolRatio: 0.5 }), criteria).pass).toBe(false);
  });

  it('NaN — провал, а ровный фон без границ с обеих сторон — не провал', () => {
    const criteria = criteriaFor(undefined);
    expect(judge(result({ p95Css: Number.NaN }), criteria).pass).toBe(false);
    const flat = result({ refEdges: 0, actualEdges: 0, p95Css: Number.NaN });
    expect(judge(flat, criteria).pass).toBe(true);
  });

  it('область целиком под масками — провал, а не «совпало»', () => {
    // Например, история сетки против 9328 с областью внутри compareOnly-исключения.
    const masked = result({ refEdges: 0, actualEdges: 0 }, 0);
    const verdict = judge(masked, criteriaFor(undefined));
    expect(verdict.pass).toBe(false);
    expect(verdict.failures[0]).toMatch(/под масками/);
  });
});

describe('адреса', () => {
  it('кадр истории — iframe.html без UI Storybook', () => {
    expect(storyUrl('http://127.0.0.1:6006/', 'smoke-hero-search--search-9294')).toBe(
      'http://127.0.0.1:6006/iframe.html?id=smoke-hero-search--search-9294&viewMode=story',
    );
  });

  it('папка результатов — по id истории, без лишних символов', () => {
    expect(outputDirFor('smoke-hero-search--search-9294')).toMatch(
      /visual\/\.output\/smoke-hero-search--search-9294$/,
    );
    expect(outputDirFor('a/b c')).toMatch(/visual\/\.output\/a_b_c$/);
  });
});
