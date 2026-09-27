import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { thumbHashToApproximateAspectRatio } from 'thumbhash';
import { describe, expect, it } from 'vitest';
import {
  decodeBudget,
  estimateDecodeBytes,
  IMAGE_MAX_SIDE,
  IMAGE_PROCESS_RESERVE_BYTES,
  PermanentImageError,
  processImage,
} from '../src/images/pipeline.ts';
import { makeAvif, makeHugePngHeader, makePng, makeRotatedJpeg } from './images-helpers.ts';

// Конвейер images.process (§10): EXIF-ориентация, ≤ 2048 px, без метаданных, ключ sha256,
// ThumbHash. Картинки генерирует sharp — без файлов-фикстур.

const MiB = 1024 * 1024;

async function rejection(
  input: Buffer,
  options?: Parameters<typeof processImage>[1],
): Promise<PermanentImageError> {
  const error = await processImage(input, options).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(PermanentImageError);
  return error as PermanentImageError;
}

describe('processImage', () => {
  it('JPEG с EXIF Orientation=6: повёрнут, уменьшен до 2048 по большей стороне, без EXIF', async () => {
    const input = await makeRotatedJpeg();
    expect((await sharp(input).metadata()).orientation).toBe(6);

    const image = await processImage(input);
    // 3000×2000 после поворота — 2000×3000, вписано в 2048: 1365×2048.
    expect([image.width, image.height]).toEqual([1365, IMAGE_MAX_SIDE]);
    expect(image.contentType).toBe('image/jpeg');

    const meta = await sharp(image.body).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1365, 2048]);
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();

    const sha = createHash('sha256').update(image.body).digest('hex');
    expect(image.sha256).toBe(sha);
    expect(image.key).toBe(`images/${sha}.jpg`);

    expect(image.thumbhash.byteLength).toBeGreaterThan(5);
    expect(image.thumbhash.byteLength).toBeLessThan(40);
    expect(thumbHashToApproximateAspectRatio(image.thumbhash)).toBeCloseTo(1365 / 2048, 1);
  });

  it('одинаковый вход — тот же ключ (идемпотентность повторов)', async () => {
    const input = await makeRotatedJpeg({ r: 1, g: 2, b: 3 });
    const [a, b] = await Promise.all([processImage(input), processImage(input)]);
    expect(a.key).toBe(b.key);
  });

  it('маленькая картинка не увеличивается; реальная прозрачность — PNG', async () => {
    const image = await processImage(await makePng(true));
    expect([image.width, image.height]).toEqual([300, 200]);
    expect(image.contentType).toBe('image/png');
    expect(image.key).toMatch(/^images\/[0-9a-f]{64}\.png$/);
    expect((await sharp(image.body).metadata()).hasAlpha).toBe(true);
  });

  it('альфа-канал без прозрачности (скриншот) — JPEG', async () => {
    const image = await processImage(await makePng(false));
    expect(image.contentType).toBe('image/jpeg');
    expect((await sharp(image.body).metadata()).hasAlpha).toBe(false);
  });

  it('не изображение, SVG, обрезанный JPEG, огромное разрешение — постоянные ошибки', async () => {
    expect((await rejection(Buffer.from('not an image at all'))).reason).toBe('corrupt');

    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    );
    expect((await rejection(svg)).reason).toBe('unsupported_format');

    const jpeg = await makeRotatedJpeg();
    expect((await rejection(jpeg.subarray(0, Math.floor(jpeg.byteLength / 2)))).reason).toBe(
      'corrupt',
    );

    const huge = await rejection(await makeHugePngHeader(10_000, 8_000));
    expect(huge.reason).toBe('too_many_pixels');
    expect(huge.message).toMatch(/10000×8000/);
  });

  it('AVIF (sharp отдаёт его как heif/av1): без прозрачности — JPEG, с прозрачностью — PNG', async () => {
    const opaque = await makeAvif(false);
    expect(await sharp(opaque).metadata()).toMatchObject({ format: 'heif', compression: 'av1' });
    const jpeg = await processImage(opaque);
    expect([jpeg.width, jpeg.height, jpeg.contentType]).toEqual([640, 480, 'image/jpeg']);

    const png = await processImage(await makeAvif(true));
    expect(png.contentType).toBe('image/png');
    expect((await sharp(png.body).metadata()).hasAlpha).toBe(true);
  });

  it('одна картинка за раз: следующая ждёт, пока декодируется предыдущая', async () => {
    const finished: string[] = [];
    const big = processImage(await makeRotatedJpeg({ r: 9, g: 9, b: 9 })).then(() =>
      finished.push('big'),
    );
    const small = processImage(await makePng(true)).then(() => finished.push('small'));
    await Promise.all([big, small]);
    expect(finished).toEqual(['big', 'small']);
  });
});

describe('память декодера', () => {
  it('бюджет — лимит памяти контейнера минус резерв процесса; без лимита — 512 МБ', () => {
    expect(IMAGE_PROCESS_RESERVE_BYTES).toBe(160 * MiB);
    expect(decodeBudget(256 * MiB)).toBe(96 * MiB); // staging
    expect(decodeBudget(1024 * MiB)).toBe(864 * MiB); // прод
    expect(decodeBudget(100 * MiB)).toBe(0);
    // Node: 0 — лимита нет (macOS), 2^64−1 — cgroup без memory.max.
    expect(decodeBudget(0)).toBe(512 * MiB);
    expect(decodeBudget(2 ** 64)).toBe(512 * MiB);
  });

  it('оценка по заголовку: каналы и глубина, AVIF и прогрессивный JPEG дороже', async () => {
    const png16 = await sharp({
      create: { width: 100, height: 50, channels: 4, background: '#123456' },
    })
      .toColourspace('rgb16')
      .png()
      .toBuffer();
    // 100×50 × 4 канала × 2 байта × 2 кадра.
    expect(estimateDecodeBytes(await sharp(png16).metadata())).toBe(100 * 50 * 4 * 2 * 2);
    expect(estimateDecodeBytes(await sharp(await makeAvif(false)).metadata())).toBe(640 * 480 * 24);
    // AVIF 10/12 бит (depth ushort): с альфой около 31 байта на пиксель — оценка 32.
    const avif10 = await sharp({
      create: { width: 64, height: 48, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } },
    })
      .avif({ bitdepth: 10, effort: 0 })
      .toBuffer();
    const avif10Meta = await sharp(avif10).metadata();
    expect(avif10Meta.depth).toBe('ushort');
    expect(estimateDecodeBytes(avif10Meta)).toBe(64 * 48 * 32);

    const baseline = await makeRotatedJpeg();
    expect(estimateDecodeBytes(await sharp(baseline).metadata())).toBe(0);
    const progressive = await sharp(baseline).jpeg({ progressive: true }).toBuffer();
    expect(estimateDecodeBytes(await sharp(progressive).metadata())).toBe(3000 * 2000 * 3 * 3);
  });

  it('вход дороже бюджета — too_many_pixels с подсказкой; обычный JPEG бюджет не расходует', async () => {
    // PNG 5000×4000 RGBA (только заголовок): оценка 160 МБ, бюджет staging — 96 МБ.
    const png = await rejection(await makeHugePngHeader(5000, 4000), {
      decodeBudget: decodeBudget(256 * MiB),
    });
    expect(png.reason).toBe('too_many_pixels');
    expect(png.message).toBe(
      'PNG 5000×4000 слишком большой для обработки: уменьшите разрешение до 12,5 Мп ' +
        'или сохраните как обычный JPEG',
    );
    // Бюджета нет совсем (контейнер меньше резерва) — без числа.
    expect((await rejection(await makePng(true), { decodeBudget: 0 })).message).toBe(
      'PNG 300×200 слишком большой для обработки: уменьшите разрешение или сохраните как обычный JPEG',
    );

    const jpeg = await makeRotatedJpeg();
    const progressive = await sharp(jpeg).jpeg({ progressive: true }).toBuffer();
    const rejected = await rejection(progressive, { decodeBudget: 30 * MiB });
    // Прогрессивный JPEG: тот же кадр обычным JPEG бюджет не расходует — это и подсказываем.
    expect(rejected.message).toMatch(
      /^JPEG 3000×2000 слишком большой .* до 3,4 Мп или сохраните как обычный \(не прогрессивный\) JPEG$/,
    );

    const image = await processImage(jpeg, { decodeBudget: 0 });
    expect(image.contentType).toBe('image/jpeg');
  });
});
