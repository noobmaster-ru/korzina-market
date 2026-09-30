// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fixturesManifest } from '../fixtures.manifest.ts';
import { refsManifest } from '../refs.manifest.ts';
import type { RectCss } from './types.ts';

const FRAME = { width: 390, height: 2156 / 3 };
const inFrame = (r: RectCss) =>
  r.x >= 0 &&
  r.y >= 0 &&
  r.width > 0 &&
  r.height > 0 &&
  r.x + r.width <= FRAME.width + 1e-6 &&
  r.y + r.height <= FRAME.height + 1e-6;

describe('refs.manifest', () => {
  const ids = Object.keys(refsManifest);

  it('экраны Mini App 9294–9303, 9305–9322, 9325–9328 и этапа 6 — без чата 9304, бота и удержания 9442', () => {
    const expected = [
      ...Array.from({ length: 10 }, (_, i) => 9294 + i),
      ...Array.from({ length: 18 }, (_, i) => 9305 + i),
      9325,
      9326,
      9327,
      9328,
      // Этап 6: без бота 9437–9439 и 9465–9467, профиля бота 9457, удержания 9442 (не делаем),
      // замков 9450 и 9452 (не переносим) и системного диалога 9469.
      9440,
      9441,
      9443,
      9444,
      9445,
      9446,
      9447,
      9448,
      9449,
      9451,
      9453,
      9454,
      9455,
      9458,
      9459,
      9460,
      9461,
      9462,
      9463,
      9464,
      9468,
    ].map(String);
    expect(ids.sort()).toEqual(expected);
  });

  it('у каждой записи верный id, экран и прямоугольники в пределах кадра 390×718,67', () => {
    for (const [id, entry] of Object.entries(refsManifest)) {
      expect(entry.id).toBe(id);
      expect(entry.screen.length).toBeGreaterThan(0);
      for (const r of [...entry.masks, ...(entry.compareOnly ?? [])]) {
        expect(inFrame(r), `${id}: ${r.reason}`).toBe(true);
        expect(r.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it('индикатор Home замаскирован везде, бренд — на развёрнутом синем хедере', () => {
    for (const entry of Object.values(refsManifest)) {
      expect(entry.masks.some((m) => m.reason.startsWith('Индикатор Home'))).toBe(true);
    }
    for (const id of ['9294', '9319', '9325', '9326']) {
      expect(refsManifest[id]?.masks.some((m) => m.reason.startsWith('Бренд'))).toBe(true);
    }
  });

  it('compareOnly — 9319 и 9461 (над клавиатурой), 9325 и 9328 (хедер и поиск), scrollY по §18', () => {
    expect(
      Object.values(refsManifest)
        .filter((e) => e.compareOnly)
        .map((e) => e.id),
    ).toEqual(['9319', '9325', '9328', '9461']);
    expect(refsManifest['9298']?.scrollY).toBeCloseTo(72.7, 0);
    for (const id of ['9302', '9307', '9308', '9309', '9310', '9311', '9312', '9313']) {
      expect(refsManifest[id]?.scrollY, id).toBeGreaterThan(0);
    }
    expect(refsManifest['9316']?.notes).toMatch(/по положению карточек/);
  });
});

describe('fixtures.manifest', () => {
  it('имена уникальны, эталоны есть в манифесте, рамки в кадре', () => {
    const names = fixturesManifest.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    for (const f of fixturesManifest) {
      expect(refsManifest[f.ref], f.name).toBeDefined();
      expect(inFrame(f.rect), f.name).toBe(true);
      expect(f.name).toMatch(/^[a-z0-9-]+$/);
    }
  });
});
