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
//
// Память. Вход декодируется один раз: сразу в уменьшенные пиксели sRGB 8 бит (≤ 2048 px,
// ≤ 16 МБ), по ним проверяется прозрачность и кодируется результат. Сколько памяти займёт само
// декодирование, зависит от формата: обычный JPEG libvips уменьшает ещё при чтении
// (shrink-on-load) и читает построчно, а прогрессивный JPEG, AVIF, GIF, WebP и PNG с
// чередованием строк распаковываются целиком. Поэтому до декодирования пик памяти оценивается
// по заголовку (`estimateDecodeBytes`) и сравнивается с бюджетом из лимита памяти контейнера
// (`decodeBudget`), а одновременно декодируется одна картинка на процесс (`oneAtATime`).

/** Предел по большей стороне (§10). */
export const IMAGE_MAX_SIDE = 2048;
/**
 * Предел размера загрузки: фото с телефона — единицы МБ, с запасом. [уточнить] Лимит в §10
 * не задан; тот же предел стоит показать в Uppy (`restrictions.maxFileSize`).
 */
export const IMAGE_MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
/**
 * Предел пикселей входа: 50 Мп покрывают 48-Мп камеры телефонов. Обычному JPEG этого
 * достаточно; остальное ограничивает ещё и бюджет памяти декодирования (`decodeBudget`).
 */
export const IMAGE_MAX_INPUT_PIXELS = 50_000_000;

const MiB = 1024 * 1024;
/**
 * Память, которая нужна worker помимо декодера: сам процесс (Node, pg-boss, пулы БД — около
 * 50–70 МБ под cgroup), загрузка (≤ 32 МБ, а пока тело из S3 склеивается из кусков —
 * кратковременно вдвое, packages/storage `readBody`), уменьшенные пиксели (≤ 16 МБ) и
 * кодирование результата. Замеры ревью этапа 1 на границе прежнего бюджета (резерв 128 МБ под
 * лимитом 256 МБ) давали пики до 250 МБ — отсюда ещё 32 МБ запаса.
 */
export const IMAGE_PROCESS_RESERVE_BYTES = 160 * MiB;
/** Бюджет без лимита памяти (dev на хосте, тесты): как у контейнера на 640 МБ. */
const UNCONSTRAINED_DECODE_BUDGET = 512 * MiB;

/**
 * Сколько памяти можно отдать декодеру: лимит контейнера (cgroup, `process.constrainedMemory()`)
 * минус `IMAGE_PROCESS_RESERVE_BYTES`. Staging (256 МБ, infra/deploy/staging.env) — 96 МБ,
 * прод (1 ГБ) — 864 МБ. Лимита нет (0 или 2^64−1) — `UNCONSTRAINED_DECODE_BUDGET`.
 */
export function decodeBudget(constrained: number = process.constrainedMemory()): number {
  if (!(constrained > 0) || constrained >= Number.MAX_SAFE_INTEGER) {
    return UNCONSTRAINED_DECODE_BUDGET;
  }
  return Math.max(0, constrained - IMAGE_PROCESS_RESERVE_BYTES);
}

/** Бюджет процесса: лимит памяти контейнера не меняется, пока процесс жив. */
const DEFAULT_DECODE_BUDGET = decodeBudget();

/**
 * Настройки libvips для worker (на весь процесс), под которые сняты коэффициенты
 * `estimateDecodeBytes`: кэш операций (по умолчанию до 50 МБ) бесполезен для разовых картинок;
 * один поток на картинку вместо числа ядер хоста — пик памяти ниже на 20–200 МБ, а по
 * времени разницы на замерах нет.
 */
export function configureSharp(): void {
  sharp.cache(false);
  sharp.concurrency(1);
}

/** Качество JPEG обработанного оригинала: imgproxy пережимает его ещё раз. */
const JPEG_QUALITY = 90;
/** ThumbHash принимает картинку не больше 100×100. */
const THUMBHASH_SIDE = 100;

/** Байт на отсчёт по глубине libvips (`Metadata.depth`). */
const SAMPLE_BYTES: Readonly<Record<Metadata['depth'], number>> = {
  uchar: 1,
  char: 1,
  ushort: 2,
  short: 2,
  uint: 4,
  int: 4,
  float: 4,
  complex: 8,
  double: 8,
  dpcomplex: 16,
};

/** Принимаемые форматы — названия для модератора. */
type InputFormat = 'JPEG' | 'PNG' | 'WebP' | 'AVIF' | 'GIF' | 'TIFF';

const UNSUPPORTED_HINT = 'нужен JPEG, PNG, WebP, AVIF, GIF или TIFF';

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
  /**
   * Ключ объекта: `<префикс><sha256 содержимого>.<jpg|png>` — `images/` у каталога
   * (§9 `product_images.s3_key`), `avatars/` у фото профиля (§5.4).
   */
  readonly key: string;
  readonly sha256: string;
  /** Размеры после поворота и уменьшения. */
  readonly width: number;
  readonly height: number;
  /** ThumbHash (≈ 20–25 байт) → `bytea`; клиенту — base64 (`photoSchema.thumbhash`). */
  readonly thumbhash: Buffer;
}

/**
 * Папка обработанных фото в бакете: каталог — `images/`, фото профиля пользователей —
 * `avatars/` (отдельно: их удаляет `avatars.cleanup`, картинки каталога он не трогает).
 */
export type ImageKeyPrefix = 'images/' | 'avatars/';

export interface ProcessImageOptions {
  /** Бюджет памяти декодера, байт. По умолчанию — `decodeBudget()` процесса. */
  readonly decodeBudget?: number;
  /** Папка ключа; по умолчанию `images/`. */
  readonly keyPrefix?: ImageKeyPrefix;
}

const INPUT_OPTIONS = {
  failOn: 'error',
  limitInputPixels: IMAGE_MAX_INPUT_PIXELS,
} as const satisfies SharpOptions;

async function readMetadata(input: Buffer): Promise<Metadata> {
  try {
    // Только заголовок, пиксели не декодируются: пределы проверяем сами — с понятной причиной
    // вместо общей ошибки libvips или OOM.
    return await sharp(input, { failOn: 'error', limitInputPixels: false }).metadata();
  } catch (error) {
    throw new PermanentImageError('corrupt', 'файл не читается как изображение', { cause: error });
  }
}

/**
 * Формат входа. SVG и PDF не принимаем: это не фото, а растеризация SVG тянет внешние ресурсы.
 * AVIF libvips читает загрузчиком HEIF: `format` — `heif`, кодек — в `compression` (`av1`).
 * HEIC (HEVC, фото iPhone) сборка sharp не декодирует — отказ с понятной причиной.
 */
function inputFormat(meta: Metadata): InputFormat {
  switch (meta.format) {
    case 'jpeg':
      return 'JPEG';
    case 'png':
      return 'PNG';
    case 'webp':
      return 'WebP';
    case 'gif':
      return 'GIF';
    case 'tiff':
      return 'TIFF';
    case 'heif':
      if (meta.compression === 'av1') return 'AVIF';
      throw new PermanentImageError(
        'unsupported_format',
        `HEIC (фото iPhone) не поддерживается: ${UNSUPPORTED_HINT}`,
      );
    default:
      throw new PermanentImageError(
        'unsupported_format',
        `формат ${meta.format} не поддерживается: ${UNSUPPORTED_HINT}`,
      );
  }
}

/**
 * Оценка пика памяти декодера по заголовку, с запасом. Коэффициенты — замер sharp 0.35.4
 * (libvips 8.18) в node:24-alpine под лимитом памяти контейнера:
 * - обычный JPEG: построчное чтение с уменьшением при загрузке — десятки МБ даже на 48 Мп,
 *   входят в `IMAGE_PROCESS_RESERVE_BYTES`;
 * - прогрессивный JPEG: коэффициенты DCT всего кадра — до 3 байт на канал пикселя
 *   (48 Мп 4:4:4 — около 300 МБ);
 * - AVIF: libheif и декодер AV1 — около 20 байт на пиксель при любом числе каналов у 8 бит;
 *   10 и 12 бит (`depth` ushort) с альфой — около 31 байта (замер ревью этапа 1), берём 32;
 * - PNG, WebP, GIF, TIFF: не больше двух распакованных кадров (ширина × высота × каналы ×
 *   байт на отсчёт; GIF — 1,7 кадра, PNG с чередованием — 1,5).
 */
export function estimateDecodeBytes(meta: Metadata): number {
  const pixels = meta.width * meta.height;
  switch (inputFormat(meta)) {
    case 'JPEG':
      return meta.isProgressive ? pixels * meta.channels * 3 : 0;
    case 'AVIF':
      return pixels * ((SAMPLE_BYTES[meta.depth] ?? 2) > 1 ? 32 : 24);
    default:
      return pixels * meta.channels * (SAMPLE_BYTES[meta.depth] ?? 8) * 2;
  }
}

/** Проверки входа по заголовку — до декодирования пикселей. */
function checkLimits(meta: Metadata, budget: number): void {
  const format = inputFormat(meta);
  const { width, height } = meta;
  const pixels = width * height;
  if (pixels > IMAGE_MAX_INPUT_PIXELS) {
    throw new PermanentImageError(
      'too_many_pixels',
      `разрешение ${width}×${height} больше ${IMAGE_MAX_INPUT_PIXELS / 1_000_000} Мп`,
    );
  }
  const estimate = estimateDecodeBytes(meta);
  if (estimate > budget) {
    // До скольких мегапикселей уменьшить, чтобы уложиться в бюджет этого процесса.
    const maxMp = Math.floor((budget / (estimate / pixels) / 1_000_000) * 10) / 10;
    const upTo = maxMp >= 0.1 ? ` до ${maxMp.toLocaleString('ru-RU')} Мп` : '';
    // Обычный JPEG бюджет не расходует (оценка 0), поэтому сюда JPEG попадает, только если он
    // прогрессивный: тот же кадр, сохранённый обычным JPEG, пройдёт до IMAGE_MAX_INPUT_PIXELS.
    const hint =
      format === 'JPEG'
        ? ' или сохраните как обычный (не прогрессивный) JPEG'
        : ' или сохраните как обычный JPEG';
    throw new PermanentImageError(
      'too_many_pixels',
      `${format} ${width}×${height} слишком большой для обработки: уменьшите разрешение${upTo}${hint}`,
    );
  }
}

/** Есть ли пиксель с альфой < 255 (RGBA 8 бит). */
function hasTransparentPixel(rgba: Buffer): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) return true;
  }
  return false;
}

/**
 * Одна картинка за раз на процесс, кто бы ни вызвал: бюджет `decodeBudget` рассчитан на одно
 * декодирование. Очередь images.process и так берёт по одной задаче
 * (`IMAGES_PROCESS_CONCURRENCY`), но sharp может понадобиться и другим задачам worker.
 */
let decodeSlot: Promise<unknown> = Promise.resolve();

function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = decodeSlot.then(task, task);
  decodeSlot = run.catch(() => {});
  return run;
}

/** Обрабатывает загрузку. Ошибки входа — `PermanentImageError`. */
export function processImage(
  input: Buffer,
  options: ProcessImageOptions = {},
): Promise<ProcessedImage> {
  return oneAtATime(() =>
    processExclusive(
      input,
      options.decodeBudget ?? DEFAULT_DECODE_BUDGET,
      options.keyPrefix ?? 'images/',
    ),
  );
}

async function processExclusive(
  input: Buffer,
  budget: number,
  keyPrefix: ImageKeyPrefix,
): Promise<ProcessedImage> {
  if (input.byteLength > IMAGE_MAX_UPLOAD_BYTES) {
    throw new PermanentImageError('too_large', `файл больше ${IMAGE_MAX_UPLOAD_BYTES} байт`);
  }
  checkLimits(await readMetadata(input), budget);

  try {
    // Единственное декодирование входа: поворот по EXIF, уменьшение, ICC → sRGB, 8 бит.
    const { data: pixels, info } = await sharp(input, { ...INPUT_OPTIONS, autoOrient: true })
      .resize({
        width: IMAGE_MAX_SIDE,
        height: IMAGE_MAX_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true });
    const raw = { raw: { width: info.width, height: info.height, channels: info.channels } };

    // Альфа-канал бывает и у непрозрачных картинок (скриншоты): PNG только при реальной прозрачности.
    const transparent = info.channels === 4 && hasTransparentPixel(pixels);
    const output = transparent
      ? sharp(pixels, raw).png({ compressionLevel: 9, adaptiveFiltering: true })
      : sharp(pixels, raw).flatten({ background: '#ffffff' }).jpeg({ quality: JPEG_QUALITY });
    const data = await output.toBuffer();

    const thumb = await sharp(pixels, raw)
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
      key: `${keyPrefix}${sha256}.${extension}`,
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
