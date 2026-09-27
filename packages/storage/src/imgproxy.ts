import { createHmac } from 'node:crypto';

// Подписанные URL imgproxy (PLAN §5.4, §13.1) — та же схема, что у infra/dev/sign-img-url.ts:
//   /img/<подпись>/<пресет>[:x2|:x3]/<base64url(источник)>.<avif|webp>
// Пресеты — infra/imgproxy/presets.conf (IMGPROXY_ONLY_PRESETS=true: в URL только их имена),
// плотность — отдельные пресеты x2/x3 через «:». Подпись: base64url(HMAC-SHA256(key, salt ‖ путь)),
// путь без IMGPROXY_PATH_PREFIX. Ключ и соль — hex (IMGPROXY_KEY, IMGPROXY_SALT).

/** Пресеты мест из §5.4 (имена — как в presets.conf). */
export const IMGPROXY_PRESETS = [
  'tile',
  'thumb',
  'card',
  'gallery',
  'avatar',
  'supplier-thumb',
  'supplier-hero',
  'hot',
] as const;
export type ImgproxyPreset = (typeof IMGPROXY_PRESETS)[number];

/** Плотности в ответах API: @2x и @3x (§5.4); 1x — только для отладки и админки. */
export const IMGPROXY_DENSITIES = [2, 3] as const;
export type ImgproxyDensity = 1 | 2 | 3;

/** Форматы для `<picture>`: AVIF, фолбэк WebP (§5.3). Формат задаёт расширение URL. */
export const IMGPROXY_FORMATS = ['avif', 'webp'] as const;
export type ImgproxyFormat = (typeof IMGPROXY_FORMATS)[number];

/** `= IMGPROXY_PATH_PREFIX` (infra/imgproxy/imgproxy.env): один origin, §4. */
export const IMGPROXY_PATH_PREFIX = '/img';

export interface ImgproxyConfig {
  /** IMGPROXY_KEY, hex. */
  readonly key: string;
  /** IMGPROXY_SALT, hex. */
  readonly salt: string;
  /** IMG_SOURCE_PREFIX: `local:///` в dev, `s3://<bucket>/` в проде. */
  readonly sourcePrefix: string;
  /** Префикс пути на origin; по умолчанию `/img`. */
  readonly pathPrefix?: string;
}

/** Набор для `srcset`: `<source type="image/avif" srcset="{x2} 2x, {x3} 3x">`. */
export interface ImageDensitySet {
  readonly x2: string;
  readonly x3: string;
}

/** URL одного пресета в обоих форматах — форма `imageSourcesSchema` из @tema/contracts. */
export interface ImageSources {
  readonly avif: ImageDensitySet;
  readonly webp: ImageDensitySet;
}

export interface ImgproxySigner {
  /** Относительный URL (`/img/…`) картинки `key` в пресете, плотности и формате. */
  url(
    key: string,
    preset: ImgproxyPreset,
    options?: { readonly density?: ImgproxyDensity; readonly format?: ImgproxyFormat },
  ): string;
  /** URL @2x/@3x в AVIF и WebP — то, что уходит клиенту в DTO картинки. */
  sources(key: string, preset: ImgproxyPreset): ImageSources;
  /**
   * Все URL картинки для прогрева nginx-кэша (§10 images.process): пресеты × @2x/@3x × форматы.
   */
  warmupUrls(key: string, presets: readonly ImgproxyPreset[]): string[];
}

const HEX = /^(?:[0-9a-f]{2})+$/i;

function hexBytes(value: string, name: string): Buffer {
  if (!HEX.test(value)) {
    throw new Error(`imgproxy: ${name} должен быть непустой hex-строкой чётной длины`);
  }
  return Buffer.from(value, 'hex');
}

/**
 * Подпись пути imgproxy: `base64url(HMAC-SHA256(key, salt ‖ path))`. `path` начинается с `/`
 * и не содержит IMGPROXY_PATH_PREFIX.
 */
export function signImgproxyPath(path: string, key: string, salt: string): string {
  return createHmac('sha256', hexBytes(key, 'key'))
    .update(hexBytes(salt, 'salt'))
    .update(path)
    .digest('base64url');
}

/**
 * Ключ объекта → сегмент источника: base64url полного URL источника. Без экранирования и без
 * «//» в пути: nginx передаёт путь imgproxy как есть (infra/imgproxy/imgproxy.env).
 */
function sourceSegment(sourcePrefix: string, key: string): string {
  return Buffer.from(sourcePrefix + key.replace(/^\/+/, '')).toString('base64url');
}

function processingOptions(preset: ImgproxyPreset, density: ImgproxyDensity): string {
  return density === 1 ? preset : `${preset}:x${density}`;
}

export function createImgproxySigner(config: ImgproxyConfig): ImgproxySigner {
  // Проверяем hex сразу: ошибка конфигурации — при старте, а не на первом запросе.
  const keyBytes = hexBytes(config.key, 'IMGPROXY_KEY');
  const saltBytes = hexBytes(config.salt, 'IMGPROXY_SALT');
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(config.sourcePrefix)) {
    throw new Error(
      'imgproxy: IMG_SOURCE_PREFIX должен быть URL-префиксом (local:///, s3://bucket/)',
    );
  }
  const pathPrefix = (config.pathPrefix ?? IMGPROXY_PATH_PREFIX).replace(/\/+$/, '');

  const sign = (path: string): string =>
    createHmac('sha256', keyBytes).update(saltBytes).update(path).digest('base64url');

  const url: ImgproxySigner['url'] = (key, preset, options = {}) => {
    if (key.trim() === '') throw new Error('imgproxy: пустой ключ картинки');
    const density = options.density ?? 1;
    const format = options.format ?? 'webp';
    const path = `/${processingOptions(preset, density)}/${sourceSegment(config.sourcePrefix, key)}.${format}`;
    return `${pathPrefix}/${sign(path)}${path}`;
  };

  const sources: ImgproxySigner['sources'] = (key, preset) => ({
    avif: {
      x2: url(key, preset, { density: 2, format: 'avif' }),
      x3: url(key, preset, { density: 3, format: 'avif' }),
    },
    webp: {
      x2: url(key, preset, { density: 2, format: 'webp' }),
      x3: url(key, preset, { density: 3, format: 'webp' }),
    },
  });

  const warmupUrls: ImgproxySigner['warmupUrls'] = (key, presets) =>
    presets.flatMap((preset) =>
      IMGPROXY_DENSITIES.flatMap((density) =>
        IMGPROXY_FORMATS.map((format) => url(key, preset, { density, format })),
      ),
    );

  return { url, sources, warmupUrls };
}
