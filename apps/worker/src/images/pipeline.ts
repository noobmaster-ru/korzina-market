import { createHash } from 'node:crypto';
import sharp, { type Metadata, type SharpOptions } from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';

// Обработка загруженного фото для `images.process` (PLAN §10, §3 «Изображения», §9):
// ориентация по EXIF → не больше 2048 px по большей стороне → пересохранение без метаданных
// (EXIF с геометкой, XMP, ICC — цвет переводится в sRGB) → ключ объекта по sha256 содержимого
// → ThumbHash для заглушки на клиенте (§5.3).
//
// Формат обработанного оригинала: JPEG q90, а при реальной прозрачности — PNG. Это источник для
// imgproxy, который сам кодирует AVIF/WebP под пресеты (§5.4); наружу он не отдаётся.

/** Предел по большей стороне (§10). */
export const IMAGE_MAX_SIDE = 2048;
/**
 * Предел размера загрузки: фото с телефона — единицы МБ, с запасом. [уточнить] Лимит в §10
 * не задан; тот же предел стоит показать в Uppy (`restrictions.maxFileSize`).
 */
export const IMAGE_MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
/**
 * Предел пикселей входа: 50 Мп покрывают 48-Мп камеры телефонов. Больше — отказ: декодирование
 * огромного PNG не помещается в память контейнера worker (256 МБ на staging).
 */
export const IMAGE_MAX_INPUT_PIXELS = 50_000_000;
/** Качество JPEG обработанного оригинала: imgproxy пережимает его ещё раз. */
const JPEG_QUALITY = 90;
/** ThumbHash принимает картинку не больше 100×100. */
const THUMBHASH_SIDE = 100;

/**
 * Входные форматы. SVG и PDF не принимаем: это не фото, а растеризация SVG тянет внешние
 * ресурсы. HEIC (iPhone) libvips из сборки sharp не декодирует — отказ с понятной причиной.
 */
const ACCEPTED_FORMATS: ReadonlySet<string> = new Set([
  'jpeg',
  'png',
  'webp',
  'avif',
  'gif',
  'tiff',
]);

export type PermanentImageReason =
  | 'missing_upload'
  | 'too_large'
  | 'unsupported_format'
  | 'too_many_pixels'
  | 'corrupt';

/**
 * Ошибка, которую повтор не исправит (битый файл, не тот формат, нет загрузки): задача
 * завершается без повторов, фото получает статус failed с причиной для модератора.
 */
export class PermanentImageError extends Error {
  override readonly name = 'PermanentImageError';
  readonly reason: PermanentImageReason;

  constructor(reason: PermanentImageReason, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}

export interface ProcessedImage {
  readonly body: Buffer;
  readonly contentType: 'image/jpeg' | 'image/png';
  /** Ключ объекта: `images/<sha256 содержимого>.<jpg|png>` (§9 `product_images.s3_key`). */
  readonly key: string;
  readonly sha256: string;
  /** Размеры после поворота и уменьшения. */
  readonly width: number;
  readonly height: number;
  /** ThumbHash (≈ 20–25 байт) → `bytea`; клиенту — base64 (`photoSchema.thumbhash`). */
  readonly thumbhash: Buffer;
}

const INPUT_OPTIONS = {
  failOn: 'error',
  limitInputPixels: IMAGE_MAX_INPUT_PIXELS,
} as const satisfies SharpOptions;

async function readMetadata(input: Buffer): Promise<Metadata> {
  try {
    // Только заголовок, пиксели не декодируются: предел разрешения проверяем сами — с понятной
    // причиной вместо общей ошибки libvips.
    return await sharp(input, { failOn: 'error', limitInputPixels: false }).metadata();
  } catch (error) {
    throw new PermanentImageError('corrupt', 'файл не читается как изображение', { cause: error });
  }
}

/** Обрабатывает загрузку. Ошибки входа — `PermanentImageError`. */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.byteLength > IMAGE_MAX_UPLOAD_BYTES) {
    throw new PermanentImageError('too_large', `файл больше ${IMAGE_MAX_UPLOAD_BYTES} байт`);
  }
  const meta = await readMetadata(input);
  if (!ACCEPTED_FORMATS.has(meta.format)) {
    throw new PermanentImageError(
      'unsupported_format',
      `формат ${meta.format} не поддерживается: нужен JPEG, PNG, WebP, AVIF, GIF или TIFF`,
    );
  }
  if (meta.width * meta.height > IMAGE_MAX_INPUT_PIXELS) {
    throw new PermanentImageError(
      'too_many_pixels',
      `разрешение ${meta.width}×${meta.height} больше ${IMAGE_MAX_INPUT_PIXELS / 1_000_000} Мп`,
    );
  }

  const resized = () =>
    sharp(input, { ...INPUT_OPTIONS, autoOrient: true }).resize({
      width: IMAGE_MAX_SIDE,
      height: IMAGE_MAX_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    });

  try {
    // Альфа-канал бывает и у непрозрачных картинок (скриншоты): PNG только при реальной прозрачности.
    const transparent = meta.hasAlpha && !(await resized().stats()).isOpaque;
    const output = transparent
      ? resized().png({ compressionLevel: 9, adaptiveFiltering: true })
      : resized().flatten({ background: '#ffffff' }).jpeg({ quality: JPEG_QUALITY });
    const { data, info } = await output.toBuffer({ resolveWithObject: true });

    const thumb = await sharp(data)
      .resize(THUMBHASH_SIDE, THUMBHASH_SIDE, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const thumbhash = Buffer.from(rgbaToThumbHash(thumb.info.width, thumb.info.height, thumb.data));

    const sha256 = createHash('sha256').update(data).digest('hex');
    const extension = transparent ? 'png' : 'jpg';
    return {
      body: data,
      contentType: transparent ? 'image/png' : 'image/jpeg',
      key: `images/${sha256}.${extension}`,
      sha256,
      width: info.width,
      height: info.height,
      thumbhash,
    };
  } catch (error) {
    // Заголовок прочитался, а пиксели — нет (обрезанный файл): повтор не поможет.
    throw new PermanentImageError('corrupt', 'изображение повреждено', { cause: error });
  }
}
