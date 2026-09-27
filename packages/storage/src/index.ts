// S3 и картинки (PLAN §5.4, §9, §10). Подпись URL imgproxy — src/imgproxy.ts.
//
// Отклонение от §16: пакета storage в структуре репозитория плана нет. Это общий код api и
// worker — подпись URL imgproxy (§5.4), S3-клиент для загрузок админки и images.process (§10,
// §11) и fake-S3 для их тестов. Ни в один пакет §16 он не ложится: domain — доменные правила
// без знания о платформе, telegram и yookassa — клиенты своих платформ. Отдельный пакет ещё и
// держит aws4fetch вне бандлов, которым S3 не нужен (вход ./s3, ниже).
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
