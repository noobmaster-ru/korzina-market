// S3 и картинки (PLAN §5.4, §9, §10). Подпись URL imgproxy — src/imgproxy.ts.
//
// Клиент S3 — отдельный вход `@tema/storage/s3` (src/s3.ts): он тянет aws4fetch, а бандлы
// apps/* пропускают только сторонние пакеты, объявленные в самом приложении
// (forbidBundledDependencies в vite.config.ts). Кому нужен только imgproxy (API Mini App), тот
// не должен объявлять aws4fetch. Отсюда — только типы S3 (стираются при сборке).
// Тестовый fake-S3 — вход `@tema/storage/testing`.
export {
  createImgproxySigner,
  IMGPROXY_DENSITIES,
  IMGPROXY_FORMATS,
  IMGPROXY_PATH_PREFIX,
  IMGPROXY_PRESETS,
  type ImageDensitySet,
  type ImageSources,
  type ImgproxyConfig,
  type ImgproxyDensity,
  type ImgproxyFormat,
  type ImgproxyPreset,
  type ImgproxySigner,
  signImgproxyPath,
} from './imgproxy.ts';
export type {
  S3Client,
  S3Config,
  S3Object,
  S3ObjectInfo,
  S3Operation,
  S3Part,
  S3PresignedRequest,
  S3PresignRequest,
  S3PutOptions,
} from './s3.ts';
