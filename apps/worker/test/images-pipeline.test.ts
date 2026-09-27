import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { thumbHashToApproximateAspectRatio } from 'thumbhash';
import { describe, expect, it } from 'vitest';
import { IMAGE_MAX_SIDE, PermanentImageError, processImage } from '../src/images/pipeline.ts';
import { makeHugePngHeader, makePng, makeRotatedJpeg } from './images-helpers.ts';

// Конвейер images.process (§10): EXIF-ориентация, ≤ 2048 px, без метаданных, ключ sha256,
// ThumbHash. Картинки генерирует sharp — без файлов-фикстур.

async function rejection(input: Buffer): Promise<PermanentImageError> {
  const error = await processImage(input).then(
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
});
