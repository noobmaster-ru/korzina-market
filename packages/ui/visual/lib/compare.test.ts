// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compareImages } from './compare.ts';
import { createImage, cropDevice, DPR, decodePng, encodePng } from './image.ts';
import { sourcePath, WEBVIEW_TOP } from './paths.ts';
import { loadSourceSrgb } from './source.ts';
import type { RGBAImage } from './types.ts';

const W = 390 * DPR;
const H = 300 * DPR;

/** Светлый фон с тёмным квадратом и кругом (device px) — синтетический «экран». */
function scene(dx = 0, dy = 0): RGBAImage {
  const img = createImage(W, H, [243, 246, 251, 255]);
  const paint = (x: number, y: number, rgb: number[]) =>
    img.data.set([...rgb, 255], (y * W + x) * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x >= 150 + dx && x < 450 + dx && y >= 120 + dy && y < 420 + dy) paint(x, y, [32, 42, 54]);
      if (Math.hypot(x - 800 - dx, y - 450 - dy) < 150) paint(x, y, [10, 128, 251]);
    }
  }
  return img;
}

/**
 * «Фото»: плотная текстура из перекрывающихся кругов случайного радиуса и яркости
 * (детерминированный LCG), сдвинутая на dx device px: границы всех направлений.
 */
function texture(dx = 0): RGBAImage {
  const img = createImage(W, H, [128, 128, 128, 255]);
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (seed >>> 8) / 0x1000000;
  };
  for (let i = 0; i < 6000; i++) {
    const cx = random() * W + dx;
    const cy = random() * H;
    const r = 3 + random() * 12;
    const v = Math.round(30 + random() * 200);
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, cx + r); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) img.data.set([v, v, v, 255], (y * W + x) * 4);
      }
    }
  }
  return img;
}

/** Картинка, сдвинутая на (dx; dy) device px; край дублируется. */
function shifted(img: RGBAImage, dx: number, dy: number): RGBAImage {
  const out = createImage(img.width, img.height);
  for (let y = 0; y < img.height; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, y - dy));
    for (let x = 0; x < img.width; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, x - dx));
      const from = (sy * img.width + sx) * 4;
      out.data.set(img.data.subarray(from, from + 4), (y * img.width + x) * 4);
    }
  }
  return out;
}

const outDirs: string[] = [];
afterAll(() => {
  for (const dir of outDirs) rmSync(dir, { recursive: true, force: true });
});

// Каждый тест — попиксельное сравнение кадров 1170×900 на чистом JS: локально 0,2–2,7 с, на
// раннере GitHub (2 vCPU у приватного репозитория) — до 25 с. Лимит — как у регрессии ниже.
describe('compareImages', { timeout: 30_000 }, () => {
  it('одинаковые картинки: ноль разницы и границы совпадают', async () => {
    const res = await compareImages(scene(), scene());
    expect(res.diffPixels).toBe(0);
    expect(res.comparedPixels).toBe(W * H);
    expect(res.edge.refEdges).toBeGreaterThan(1000);
    expect(res.edge.actualEdges).toBe(res.edge.refEdges);
    expect(res.edge.p95Css).toBe(0);
    expect(res.edge.maxCss).toBe(0);
    expect(res.edge.withinTolRatio).toBe(1);
    expect(res.edge.reverseWithinTolRatio).toBe(1);
    expect(res.region).toEqual({ x: 0, y: 0, width: 390, height: 300 });
  });

  it('сдвиг фигуры на 3 device px (1 CSS px) → p95 ≈ 1 CSS px, всё в допуске 2', async () => {
    const res = await compareImages(scene(3, 0), scene());
    expect(res.diffPixels).toBeGreaterThan(0);
    expect(res.edge.p95Css).toBeGreaterThanOrEqual(0.9);
    expect(res.edge.p95Css).toBeLessThanOrEqual(1.1);
    expect(res.edge.maxCss).toBeLessThanOrEqual(1.1);
    expect(res.edge.reverseP95Css).toBeCloseTo(res.edge.p95Css, 1);
    expect(res.edge.withinTolRatio).toBe(1);
    // С допуском меньше сдвига вертикальные края выпадают.
    const strict = await compareImages(scene(3, 0), scene(), { tolCss: 0.5 });
    expect(strict.edge.withinTolRatio).toBeLessThan(0.8);
  });

  it('сдвиг по диагонали на 3 CSS px → p95 ≈ 3', async () => {
    const res = await compareImages(scene(9, 9), scene());
    expect(res.edge.p95Css).toBeGreaterThanOrEqual(2.8);
    expect(res.edge.p95Css).toBeLessThanOrEqual(4.3);
    expect(res.edge.withinTolRatio).toBeLessThan(0.5);
  });

  it('пара — граница той же полярности: инвертированная фигура на том же месте не совпадает', async () => {
    const plate = (rgb: number[]) => {
      const img = createImage(W, H, [150, 150, 150, 255]);
      for (let y = 150; y < 450; y++) {
        for (let x = 150; x < 750; x++) img.data.set([...rgb, 255], (y * W + x) * 4);
      }
      return img;
    };
    // Края светлой плашки лежат там же, где у тёмной, но перепад яркости в другую сторону.
    const res = await compareImages(plate([250, 250, 250]), plate([30, 30, 30]));
    expect(res.edge.refEdges).toBeGreaterThan(1000);
    expect(res.edge.p95Css).toBeGreaterThan(50);
    expect(res.edge.withinTolRatio).toBeLessThan(0.05);
  });

  it('текстура: сдвиг меряется точно — 1 и 2 CSS px в допуске, 3 CSS px — нет', async () => {
    const ref = texture();
    const one = await compareImages(texture(3), ref);
    expect(one.edge.p95Css).toBeLessThanOrEqual(1.1);
    expect(one.edge.withinTolRatio).toBeGreaterThan(0.95);
    const two = await compareImages(texture(6), ref);
    expect(two.edge.p95Css).toBeLessThanOrEqual(2.1);
    const three = await compareImages(texture(9), ref);
    expect(three.edge.p95Css).toBeGreaterThan(2);
    expect(three.edge.withinTolRatio).toBeLessThan(0.95);
  });

  it('цвет: перекраска заливки без сдвига видна в color и в diff', async () => {
    const recolored = (delta: number) => {
      const img = scene();
      for (let p = 0; p < W * H; p++) {
        // Только фон (светлые пиксели), фигуры и их края не трогаем.
        if ((img.data[p * 4] ?? 0) === 243) {
          img.data.set([243 - delta, 246 - delta, 251 - delta / 2, 255], p * 4);
        }
      }
      return img;
    };
    const same = await compareImages(scene(), scene());
    expect(same.color).toMatchObject({ p99: 0, max: 0 });
    expect(same.color.pixels).toBeGreaterThan(W * H * 0.8);
    const res = await compareImages(recolored(20), scene());
    expect(res.edge.p95Css).toBe(0);
    expect(res.color.p99).toBe(20);
    // Порог pixelmatch 0,03 (≈ 8 уровней): при 0,1 такая перекраска давала diff 0.
    expect(res.diffRatio).toBeGreaterThan(0.5);
    const slight = await compareImages(recolored(2), scene());
    expect(slight.color.max).toBe(2);
    expect(slight.diffPixels).toBe(0);
  });

  it('маска исключает область из пиксельного diff и из границ', async () => {
    const actual = scene();
    // «Лишний» элемент в правом верхнем углу (CSS 340–380 × 10–50).
    for (let y = 30; y < 150; y++) {
      for (let x = 1020; x < 1140; x++) actual.data.set([255, 0, 0, 255], (y * W + x) * 4);
    }
    const unmasked = await compareImages(actual, scene());
    expect(unmasked.diffPixels).toBeGreaterThan(10_000);
    expect(unmasked.edge.reverseWithinTolRatio).toBeLessThan(1);

    const masked = await compareImages(actual, scene(), {
      masks: [{ x: 338, y: 8, width: 44, height: 44 }],
    });
    expect(masked.diffPixels).toBe(0);
    expect(masked.comparedPixels).toBe(W * H - 132 * 132);
    expect(masked.edge.reverseWithinTolRatio).toBe(1);
    expect(masked.edge.p95Css).toBe(0);
  });

  it('край вдоль границы маски: точка без пары из-за сдвига на 1 device px не считается', async () => {
    // Как поиск 9294 под маской бренда: верх плашки на строке 195, маска — строки 0–194.
    // У снимка плашка на 1 device px выше, и её верхний край уходит в маску.
    const plate = (top: number) => {
      const img = createImage(W, H, [243, 246, 251, 255]);
      for (let y = top; y < 600; y++) {
        for (let x = 150; x < 1050; x++) img.data.set([32, 42, 54, 255], (y * W + x) * 4);
      }
      return img;
    };
    const res = await compareImages(plate(194), plate(195), {
      masks: [{ x: 0, y: 0, width: 390, height: 195 / DPR }],
    });
    expect(res.edge.p95Css).toBeLessThanOrEqual(1);
    expect(res.edge.reverseP95Css).toBeLessThanOrEqual(1);
    expect(res.edge.withinTolRatio).toBe(1);
    expect(res.edge.reverseWithinTolRatio).toBe(1);
    // Края дальше пояса (бока и низ плашки) в метрике остаются.
    expect(res.edge.refEdges).toBeGreaterThan(1000);
  });

  it('compareOnly оставляет в сравнении только заданные области', async () => {
    const res = await compareImages(scene(30, 0), scene(), {
      compareOnly: [{ x: 0, y: 200, width: 390, height: 100 }],
    });
    expect(res.diffPixels).toBe(0);
    expect(res.comparedPixels).toBe(W * 300);
  });

  it('region обрезает сравнение; снимок размером с region считается вырезкой', async () => {
    const shifted = scene(0, 30); // обе фигуры уехали на 10 CSS px вниз
    const region = { x: 180, y: 0, width: 210, height: 300 };
    const res = await compareImages(scene(), scene(), { region });
    expect(res.region).toEqual(region);
    expect(res.comparedPixels).toBe(210 * DPR * 300 * DPR);

    const left = { x: 0, y: 0, width: 160, height: 300 };
    const withShift = await compareImages(shifted, scene(), { region: left });
    expect(withShift.diffPixels).toBeGreaterThan(0);

    // Вырезка той же области из снимка — те же метрики.
    const crop = cropDevice(shifted, { x0: 0, y0: 0, x1: 480, y1: H });
    const fromCrop = await compareImages(crop, scene(), { region: left });
    expect(fromCrop.region).toEqual(left);
    expect(fromCrop.diffPixels).toBe(withShift.diffPixels);
    expect(fromCrop.edge.p95Css).toBe(withShift.edge.p95Css);
  });

  it('кадры разной высоты сравниваются по пересечению', async () => {
    const short = cropDevice(scene(), { x0: 0, y0: 0, x1: W, y1: H - 2 });
    const res = await compareImages(short, scene());
    expect(res.region.height).toBeCloseTo((H - 2) / DPR, 5);
    expect(res.diffPixels).toBe(0);
  });

  it('пустая область под масками: comparedPixels 0, границ нет', async () => {
    const res = await compareImages(scene(30, 0), scene(), {
      masks: [{ x: 0, y: 0, width: 390, height: 300 }],
    });
    expect(res.comparedPixels).toBe(0);
    expect(res.edge.refEdges).toBe(0);
    expect(res.color.pixels).toBe(0);
  });

  it('принимает PNG-буферы и пишет картинки сравнения только с outDir', async () => {
    const withoutOut = await compareImages(encodePng(scene(3, 0)), encodePng(scene()));
    expect(Object.values(withoutOut.files).every((f) => f === '')).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'tema-compare-'));
    outDirs.push(dir);
    const res = await compareImages(scene(3, 0), scene(), { outDir: dir, name: 'shift' });
    for (const file of Object.values(res.files)) {
      expect(file.startsWith(dir)).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(0);
    }
    const side = decodePng(readFileSync(res.files.sideBySide));
    expect(side.width).toBe(W * 3 + 24);
    expect(side.height).toBe(H);
  });
});

describe('регрессия на эталоне 9300 (карточка товара с фото)', () => {
  it('сдвиг карточки на 3 CSS px — провал, на 1 CSS px — в допуске', async () => {
    // Без учёта направления и полярности границ фото давало случайную пару ближе 2 px,
    // и сдвиг на 3 CSS px проходил: p95 1,80 / 1,89, в допуске 96 %. Эталон собирается
    // из исходника в памяти (как `pnpm refs`), visual/refs не нужен.
    const { image } = await loadSourceSrgb(sourcePath('9300'));
    const ref = cropDevice(image, { x0: 0, y0: WEBVIEW_TOP, x1: image.width, y1: image.height });
    const region = { x: 4, y: 74, width: 192, height: 292 };
    const three = await compareImages(shifted(ref, 3 * DPR, 0), ref, { region });
    expect(three.edge.p95Css).toBeGreaterThan(2);
    expect(three.edge.withinTolRatio).toBeLessThan(0.95);
    const one = await compareImages(shifted(ref, DPR, 0), ref, { region });
    expect(one.edge.p95Css).toBeLessThanOrEqual(1);
    expect(one.edge.withinTolRatio).toBeGreaterThan(0.99);
  }, 30_000);
});
