import { isIP } from 'node:net';
import { parseApiRoots } from '@tema/telegram';
import { type YooKassaConfig, yookassaConfigFromEnv } from '@tema/yookassa';
import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

type Env = Readonly<Record<string, string | undefined>>;

// Пустая строка в .env (`BOT_TOKEN=`) значит «не задано»: срабатывает дефолт или ошибка обязательного поля.
function optionalEnv<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema);
}

function positiveInt(defaultValue: number) {
  return optionalEnv(z.coerce.number().int().positive().default(defaultValue));
}

/**
 * Адрес или подсеть прокси, которым Fastify доверяет X-Forwarded-For (§6.2, §13.1).
 * Только конкретные адреса Caddy: `true`, ключевые слова proxy-addr и /0 не принимаем,
 * иначе клиент подделает свой IP заголовком (IP allowlist вебхуков ЮKassa, лимиты §6.4).
 */
function isProxyAddress(entry: string): boolean {
  const parts = entry.split('/');
  if (parts.length > 2) return false;
  const [address = '', prefix] = parts;
  const version = isIP(address);
  if (version === 0) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits > 0 && bits <= (version === 4 ? 32 : 128);
}

const trustProxySchema = z
  .string()
  .default('')
  .transform((value, ctx) => {
    const entries = value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
    const invalid = entries.filter((entry) => !isProxyAddress(entry));
    if (invalid.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: `ожидаются IP-адреса или подсети через запятую, не подходят: ${invalid.join(', ')}`,
      });
      return z.NEVER;
    }
    return entries;
  });

/**
 * Лимит bootstrap в минуту на личность платформы (§6.4, src/routes/bootstrap.ts). [уточнить]
 * Клиент зовёт bootstrap на старте, на 401 и при возврате в приложение (§6.1 п. 3, шторка
 * оплаты) — 20 в минуту с запасом; без лимита каждый вызов с одной initData (живёт 24 ч)
 * заводит сессию на 24 ч и пишет в БД.
 */
export const BOOTSTRAP_RATE_LIMIT_PER_MIN = 20;

const databaseUrlSchema = z.url({ protocol: /^postgres(ql)?$/ });
/** Секрет ретранслятора (§13.2) — как у бота и worker. */
const MIN_RELAY_SECRET_LENGTH = 32;
const hexSchema = z.string().regex(/^(?:[0-9a-fA-F]{2})+$/, 'ожидается hex-строка');
const logLevelSchema = optionalEnv(z.enum(LOG_LEVELS).default('info'));

const apiEnvSchema = z.object({
  LOG_LEVEL: logLevelSchema,
  API_HOST: optionalEnv(z.string().default('127.0.0.1')),
  API_PORT: optionalEnv(z.coerce.number().int().min(1).max(65_535).default(3000)),
  DATABASE_URL: databaseUrlSchema,
  VALKEY_URL: z.url({ protocol: /^rediss?$/ }),
  // Отдельный Valkey для кэша каталога (allkeys-lru, без AOF): вытеснение не трогает сессии и
  // лимиты в VALKEY_URL (src/app.ts, `cacheValkey`). Пусто — кэш в VALKEY_URL.
  CATALOG_CACHE_VALKEY_URL: optionalEnv(z.url({ protocol: /^rediss?$/ }).optional()),
  // Формат токена BotFather: `<id бота>:<секрет>`.
  BOT_TOKEN: z.string().regex(/^\d+:[\w-]{30,}$/, 'ожидается токен бота вида <id>:<secret>'),
  // Bot API через ретранслятор (§13.2), как у бота и worker: счёт Stars для шторки оплаты
  // (§8.4 п. 1, этап 5.4). Пусто — оплата звёздами в Mini App недоступна.
  TG_API_ROOTS: optionalEnv(z.string().optional()),
  TG_RELAY_SECRET: optionalEnv(
    z
      .string()
      .min(MIN_RELAY_SECRET_LENGTH, `короче ${MIN_RELAY_SECRET_LENGTH} символов`)
      .optional(),
  ),
  NODE_ENV: optionalEnv(z.enum(['development', 'test', 'production']).optional()),
  // Порог auth_date initData, по умолчанию 24 ч (§6.1).
  INIT_DATA_MAX_AGE_S: positiveInt(86_400),
  // Скользящий TTL сессии в Valkey, по умолчанию 24 ч (§6.1).
  SESSION_TTL_S: positiveInt(86_400),
  // Лимит bootstrap в минуту на пользователя платформы (§6.4) [уточнить], по умолчанию 20.
  BOOTSTRAP_RATE_LIMIT_PER_MIN: positiveInt(BOOTSTRAP_RATE_LIMIT_PER_MIN),
  TRUST_PROXY: optionalEnv(trustProxySchema),
  // Подпись URL картинок imgproxy (§5.4): ключ и соль — hex, источник — local:/// или s3://<bucket>/.
  IMGPROXY_KEY: hexSchema,
  IMGPROXY_SALT: hexSchema,
  IMG_SOURCE_PREFIX: z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*:\/\/.*\/$/, 'ожидается local:/// или s3://<bucket>/'),
});

export interface ApiConfig {
  readonly logLevel: LogLevel;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly valkeyUrl: string;
  /** Valkey кэша каталога; `null` — кэш в `valkeyUrl`. */
  readonly catalogCacheValkeyUrl: string | null;
  readonly botToken: string;
  readonly initDataMaxAgeSeconds: number;
  readonly sessionTtlSeconds: number;
  readonly bootstrapRateLimitPerMin: number;
  /** Пустой список — прокси не доверяем (dev без Caddy). */
  readonly trustProxy: readonly string[];
  /** Подпись URL imgproxy (§5.4): `createImgproxySigner` из @tema/storage. */
  readonly imgproxy: { readonly key: string; readonly salt: string; readonly sourcePrefix: string };
  /** ЮKassa (§8.3, этап 5.2): `null` — не настроена, оплата картой недоступна. */
  readonly yookassa: YooKassaConfig | null;
  /** Bot API (§13.2) для счёта Stars (этап 5.4): `null` — оплата звёздами в Mini App недоступна. */
  readonly telegram: ApiTelegramConfig | null;
}

export interface ApiTelegramConfig {
  readonly apiRoots: readonly string[];
  readonly relaySecret: string | undefined;
}

/**
 * Разбирает zod-ошибку в текст без значений переменных: DATABASE_URL, VALKEY_URL и BOT_TOKEN
 * содержат секреты, а текст ошибки уходит в stderr и дальше в Loki (§13.4).
 */
function configError(error: z.ZodError, scope: string): Error {
  return new Error(`Некорректное окружение ${scope}:\n${z.prettifyError(error)}`);
}

/** Окружение процесса API (`src/main.ts`). */
export function loadConfig(env: Env = process.env): ApiConfig {
  const parsed = apiEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw configError(parsed.error, 'apps/api');
  }
  const data = parsed.data;
  return {
    logLevel: data.LOG_LEVEL,
    host: data.API_HOST,
    port: data.API_PORT,
    databaseUrl: data.DATABASE_URL,
    valkeyUrl: data.VALKEY_URL,
    catalogCacheValkeyUrl: data.CATALOG_CACHE_VALKEY_URL ?? null,
    botToken: data.BOT_TOKEN,
    initDataMaxAgeSeconds: data.INIT_DATA_MAX_AGE_S,
    sessionTtlSeconds: data.SESSION_TTL_S,
    bootstrapRateLimitPerMin: data.BOOTSTRAP_RATE_LIMIT_PER_MIN,
    trustProxy: data.TRUST_PROXY,
    imgproxy: {
      key: data.IMGPROXY_KEY,
      salt: data.IMGPROXY_SALT,
      sourcePrefix: data.IMG_SOURCE_PREFIX,
    },
    yookassa: yookassaConfigFromEnv(env),
    telegram: telegramConfig(data.TG_API_ROOTS, data.TG_RELAY_SECRET, data.NODE_ENV),
  };
}

function telegramConfig(
  apiRoots: string | undefined,
  relaySecret: string | undefined,
  nodeEnv: string | undefined,
): ApiTelegramConfig | null {
  if (apiRoots === undefined) return null;
  try {
    return {
      // http:// — только loopback вне прода (фейковый Bot API в тестах), как у бота и worker.
      apiRoots: parseApiRoots(apiRoots, { allowLoopbackHttp: nodeEnv !== 'production' }),
      relaySecret,
    };
  } catch (error) {
    // Текст ошибки parseApiRoots уже без токена.
    throw new Error(`Некорректное окружение apps/api:\n✖ ${(error as Error).message}`);
  }
}

const migrateEnvSchema = z.object({
  LOG_LEVEL: logLevelSchema,
  DATABASE_URL: databaseUrlSchema,
});

export interface MigrateConfig {
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
}

/** Окружение `src/migrate.ts`: миграциям не нужны токен бота и Valkey. */
export function loadMigrateConfig(env: Env = process.env): MigrateConfig {
  const parsed = migrateEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw configError(parsed.error, 'apps/api (migrate)');
  }
  return { logLevel: parsed.data.LOG_LEVEL, databaseUrl: parsed.data.DATABASE_URL };
}
