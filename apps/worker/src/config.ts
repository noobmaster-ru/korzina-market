import type { ImgproxyConfig, S3Config } from '@tema/storage';
import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

// `KEY=` в .env даёт пустую строку — считаем её отсутствием значения (как в api и bot).
const emptyAsUndefined = (value: unknown): unknown => (value === '' ? undefined : value);
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyAsUndefined, schema.optional());

const hexSchema = z.string().regex(/^(?:[0-9a-fA-F]{2})+$/, 'ожидается hex-строка');

const envSchema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    LOG_LEVEL: z.preprocess(emptyAsUndefined, z.enum(LOG_LEVELS).default('info')),
    // Файл-пульс для Docker HEALTHCHECK (в образе /tmp/tema-health); в dev не задан.
    HEALTH_FILE: optional(z.string()),

    // ─── images.process (§10): S3 с оригиналами (§13.1). Включается S3_BUCKET + ключи ───
    S3_BUCKET: optional(z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)),
    S3_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
    S3_REGION: optional(z.string().min(1)),
    // Ключ с правом чтения uploads/ и записи images/ в бакете (sops, infra/secrets).
    S3_ACCESS_KEY_ID: optional(z.string().min(1)),
    S3_SECRET_ACCESS_KEY: optional(z.string().min(1)),
    // path-style вместо virtual-host (локальный S3 без поддоменов бакетов).
    S3_FORCE_PATH_STYLE: optional(z.enum(['true', 'false'])),

    // ─── Прогрев пресетов в nginx-кэше (§5.4, §10). Включается IMGCACHE_URL ───
    IMGCACHE_URL: optional(z.url({ protocol: /^https?$/ })),
    // Те же ключ, соль и префикс источника, что у API: URL прогрева = URL из ответов API.
    IMGPROXY_KEY: optional(hexSchema),
    IMGPROXY_SALT: optional(hexSchema),
    IMG_SOURCE_PREFIX: optional(
      z.string().regex(/^[a-z][a-z0-9+.-]*:\/\/.*\/$/, 'ожидается local:/// или s3://<bucket>/'),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.S3_BUCKET !== undefined) {
      for (const name of ['S3_ENDPOINT', 'S3_REGION'] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'обязателен при заданном S3_BUCKET',
          });
        }
      }
    }
    // Ключи — парой. Обоих нет — обработка выключена (секретов ещё нет в sops), а не ошибка.
    if ((env.S3_ACCESS_KEY_ID === undefined) !== (env.S3_SECRET_ACCESS_KEY === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.S3_ACCESS_KEY_ID === undefined ? 'S3_ACCESS_KEY_ID' : 'S3_SECRET_ACCESS_KEY'],
        message: 'S3_ACCESS_KEY_ID и S3_SECRET_ACCESS_KEY задаются вместе',
      });
    }
    if (env.IMGCACHE_URL !== undefined) {
      for (const name of ['IMGPROXY_KEY', 'IMGPROXY_SALT', 'IMG_SOURCE_PREFIX'] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'обязателен при заданном IMGCACHE_URL',
          });
        }
      }
    }
  });

/** Настройки `images.process`: откуда брать загрузки и куда класть обработанные оригиналы. */
export interface ImagesConfig {
  readonly s3: S3Config;
  /** Прогрев imgcache; `undefined` — без прогрева (кэш наполнится первыми запросами). */
  readonly warmup:
    | {
        /** imgcache напрямую, минуя Caddy: `http://imgcache:80` в compose, `http://127.0.0.1:8081` в dev. */
        readonly imgcacheUrl: string;
        readonly imgproxy: ImgproxyConfig;
      }
    | undefined;
}

export interface WorkerConfig {
  databaseUrl: string;
  logLevel: LogLevel;
  /** Куда писать пульс healthcheck (см. health-file.ts); `undefined` — не писать. */
  healthFile: string | undefined;
  /**
   * `images.process` (§10). `undefined` — S3 не настроен: обработчик не регистрируется,
   * задачи ждут в очереди, пока worker не запустят с S3.
   */
  images: ImagesConfig | undefined;
  /** Почему `images` нет — для предупреждения при старте. */
  imagesDisabledReason?: string;
}

/**
 * Читает и валидирует окружение worker. В тексте ошибки только пути и причины,
 * без значений: DATABASE_URL и ключи S3 — секреты.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некорректное окружение apps/worker:\n${z.prettifyError(parsed.error)}`);
  }
  const data = parsed.data;
  let images: ImagesConfig | undefined;
  let imagesDisabledReason: string | undefined;
  if (data.S3_BUCKET === undefined) {
    imagesDisabledReason = 'не задан S3_BUCKET';
  } else if (data.S3_ACCESS_KEY_ID === undefined || data.S3_SECRET_ACCESS_KEY === undefined) {
    imagesDisabledReason = 'не заданы ключи S3_ACCESS_KEY_ID и S3_SECRET_ACCESS_KEY';
  } else if (data.S3_ENDPOINT !== undefined && data.S3_REGION !== undefined) {
    images = {
      s3: {
        endpoint: data.S3_ENDPOINT,
        region: data.S3_REGION,
        bucket: data.S3_BUCKET,
        accessKeyId: data.S3_ACCESS_KEY_ID,
        secretAccessKey: data.S3_SECRET_ACCESS_KEY,
        forcePathStyle: data.S3_FORCE_PATH_STYLE === 'true',
      },
      warmup:
        data.IMGCACHE_URL !== undefined &&
        data.IMGPROXY_KEY !== undefined &&
        data.IMGPROXY_SALT !== undefined &&
        data.IMG_SOURCE_PREFIX !== undefined
          ? {
              imgcacheUrl: data.IMGCACHE_URL,
              imgproxy: {
                key: data.IMGPROXY_KEY,
                salt: data.IMGPROXY_SALT,
                sourcePrefix: data.IMG_SOURCE_PREFIX,
              },
            }
          : undefined,
    };
  }
  return {
    databaseUrl: data.DATABASE_URL,
    logLevel: data.LOG_LEVEL,
    healthFile: data.HEALTH_FILE,
    images,
    ...(imagesDisabledReason === undefined ? {} : { imagesDisabledReason }),
  };
}
