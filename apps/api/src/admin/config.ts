import { isIP } from 'node:net';
import type { S3Config } from '@tema/storage';
import { z } from 'zod';

// Окружение admin API (PLAN §11). Все переменные необязательны: без них админка работает
// с безопасными значениями по умолчанию, а подпись загрузок в S3 выключена.
// Секреты (ADMIN_TOTP_KEY, S3_SECRET_ACCESS_KEY) — только из sops (infra/secrets), в текст
// ошибки значения не попадают (`z.prettifyError` печатает путь и правило, не значение).

type Env = Readonly<Record<string, string | undefined>>;

/** Пустая строка в .env — «не задано». */
function optionalEnv<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema);
}

function positiveInt(defaultValue: number, max: number) {
  return optionalEnv(z.coerce.number().int().positive().max(max).default(defaultValue));
}

/** Список через запятую или пробелы (формат ADMIN_IP_ALLOWLIST у Caddy — через пробел). */
function splitList(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/** IP или подсеть CIDR. `/0` не принимаем: это «все», то есть allowlist выключен — не задавайте его. */
function isCidr(entry: string): boolean {
  const [address = '', prefix, ...rest] = entry.split('/');
  if (rest.length > 0) return false;
  const version = isIP(address);
  if (version === 0) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits > 0 && bits <= (version === 4 ? 32 : 128);
}

function isOrigin(entry: string): boolean {
  try {
    const url = new URL(entry);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === entry;
  } catch {
    return false;
  }
}

function listSchema(check: (entry: string) => boolean, expected: string) {
  return z
    .string()
    .default('')
    .transform((value, ctx) => {
      const entries = splitList(value);
      const invalid = entries.filter((entry) => !check(entry));
      if (invalid.length > 0) {
        ctx.addIssue({ code: 'custom', message: `ожидается ${expected}` });
        return z.NEVER;
      }
      return entries;
    });
}

const adminEnvSchema = z
  .object({
    // Сессия админки: скользящий TTL простоя и абсолютный срок жизни [уточнить].
    ADMIN_SESSION_TTL_S: positiveInt(12 * 3600, 30 * 86_400),
    ADMIN_SESSION_MAX_AGE_S: positiveInt(7 * 86_400, 90 * 86_400),
    // Origin админки для проверки CSRF, например https://admin.example.ru. Пусто — Origin
    // запроса сравнивается с его же Host (тот же origin, §4).
    ADMIN_ORIGINS: optionalEnv(listSchema(isOrigin, 'origin вида https://admin.<domain>')),
    // Опциональный IP allowlist (§11): IP или CIDR через пробел или запятую. Пусто — выключен.
    ADMIN_IP_ALLOWLIST: optionalEnv(listSchema(isCidr, 'IP или подсети CIDR (без /0)')),
    // Защита входа от перебора [уточнить] (login-limiter.ts): попыток на email с одного IP
    // (обнуляется верным входом) и на IP за окно — сверх них 429.
    ADMIN_LOGIN_MAX_ATTEMPTS_EMAIL: positiveInt(5, 1000),
    ADMIN_LOGIN_MAX_ATTEMPTS_IP: positiveInt(20, 100_000),
    ADMIN_LOGIN_WINDOW_S: positiveInt(15 * 60, 86_400),
    // Неудач на один email со всех адресов за окно, после которых — запись в журнал и
    // предупреждение в лог (алерт §13.4). Вход не блокируется [уточнить порог].
    ADMIN_LOGIN_ALERT_FAILURES_EMAIL: positiveInt(20, 100_000),
    // Ключ шифрования секретов TOTP в БД (AES-256-GCM), 32 байта hex. В dev необязателен (секрет
    // хранится открытым текстом), на staging и проде обязателен: его требует
    // infra/compose.prod.yaml (`${ADMIN_TOTP_KEY:?}`), admin:create без него там не запускается.
    ADMIN_TOTP_KEY: optionalEnv(
      z
        .string()
        .regex(/^[0-9a-fA-F]{64}$/, 'ожидается 32 байта в hex (openssl rand -hex 32)')
        .optional(),
    ),
    // Загрузки через свой origin (§11): база вида https://admin.<domain>/s3. Задана — URL из
    // uploads/sign указывают на неё, а Caddy админки пересылает запрос в бакет (Caddyfile.prod,
    // `handle_path /s3/*`). Нужна потому, что из части российских сетей S3 Timeweb напрямую
    // недоступен (проверено 27.09.2026). Пусто — браузер грузит прямо в S3.
    ADMIN_UPLOAD_PROXY_BASE: optionalEnv(z.url({ protocol: /^https?$/ }).optional()),
    // S3 для подписи загрузок Uppy (§11) — те же переменные, что у worker (images.process).
    S3_BUCKET: optionalEnv(
      z
        .string()
        .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)
        .optional(),
    ),
    S3_ENDPOINT: optionalEnv(z.url({ protocol: /^https?$/ }).optional()),
    S3_REGION: optionalEnv(z.string().min(1).optional()),
    S3_ACCESS_KEY_ID: optionalEnv(z.string().min(1).optional()),
    S3_SECRET_ACCESS_KEY: optionalEnv(z.string().min(1).optional()),
    S3_FORCE_PATH_STYLE: optionalEnv(z.enum(['true', 'false']).optional()),
  })
  .superRefine((env, ctx) => {
    if (env.ADMIN_SESSION_MAX_AGE_S < env.ADMIN_SESSION_TTL_S) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_SESSION_MAX_AGE_S'],
        message: 'не меньше ADMIN_SESSION_TTL_S',
      });
    }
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
    if ((env.S3_ACCESS_KEY_ID === undefined) !== (env.S3_SECRET_ACCESS_KEY === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.S3_ACCESS_KEY_ID === undefined ? 'S3_ACCESS_KEY_ID' : 'S3_SECRET_ACCESS_KEY'],
        message: 'S3_ACCESS_KEY_ID и S3_SECRET_ACCESS_KEY задаются вместе',
      });
    }
  });

export interface AdminLoginLimits {
  /**
   * Попыток на один email с одного IP за окно (верный вход обнуляет счётчик); следующая — 429.
   * С другого адреса этот email входит: иначе знающий email блокировал бы админа извне.
   */
  readonly maxAttemptsPerEmail: number;
  /** Попыток с одного IP за окно (перебор разных email с одного адреса). */
  readonly maxAttemptsPerIp: number;
  /** Неудач на один email со всех адресов за окно до записи в журнал; вход не блокируется. */
  readonly alertFailuresPerEmail: number;
  readonly windowSeconds: number;
}

export interface AdminConfig {
  /** Скользящий TTL сессии в Valkey: без запросов дольше — вход заново. */
  readonly sessionIdleTtlSeconds: number;
  /** Абсолютный срок сессии от входа (и Max-Age cookie). */
  readonly sessionMaxAgeSeconds: number;
  /** Разрешённые Origin небезопасных запросов; пусто — тот же origin, что Host запроса. */
  readonly origins: readonly string[];
  /** IP allowlist админки (§11); пусто — выключен. */
  readonly ipAllowlist: readonly string[];
  readonly login: AdminLoginLimits;
  /** Ключ AES-256-GCM для `admin_users.totp_secret`; `null` — секреты хранятся как есть. */
  readonly totpKey: Buffer | null;
  /** S3 для подписи загрузок; `null` — не настроен (`uploads/sign` отвечает 500). */
  readonly s3: S3Config | null;
  /** База прокси загрузок (`https://admin.<domain>/s3`, без `/` в конце); `null` — прямо в S3. */
  readonly uploadProxyBase: string | null;
}

/** Значения по умолчанию — для тестов и dev без переменных. */
export const DEFAULT_ADMIN_CONFIG: AdminConfig = loadAdminConfig({});

/** Окружение admin API. Ошибка — текст без значений переменных. */
export function loadAdminConfig(env: Env = process.env): AdminConfig {
  const parsed = adminEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некорректное окружение apps/api (admin):\n${z.prettifyError(parsed.error)}`);
  }
  const data = parsed.data;
  const s3 =
    data.S3_BUCKET !== undefined &&
    data.S3_ENDPOINT !== undefined &&
    data.S3_REGION !== undefined &&
    data.S3_ACCESS_KEY_ID !== undefined &&
    data.S3_SECRET_ACCESS_KEY !== undefined
      ? {
          endpoint: data.S3_ENDPOINT,
          region: data.S3_REGION,
          bucket: data.S3_BUCKET,
          accessKeyId: data.S3_ACCESS_KEY_ID,
          secretAccessKey: data.S3_SECRET_ACCESS_KEY,
          forcePathStyle: data.S3_FORCE_PATH_STYLE === 'true',
        }
      : null;
  return {
    sessionIdleTtlSeconds: data.ADMIN_SESSION_TTL_S,
    sessionMaxAgeSeconds: data.ADMIN_SESSION_MAX_AGE_S,
    origins: data.ADMIN_ORIGINS ?? [],
    ipAllowlist: data.ADMIN_IP_ALLOWLIST ?? [],
    login: {
      maxAttemptsPerEmail: data.ADMIN_LOGIN_MAX_ATTEMPTS_EMAIL,
      maxAttemptsPerIp: data.ADMIN_LOGIN_MAX_ATTEMPTS_IP,
      alertFailuresPerEmail: data.ADMIN_LOGIN_ALERT_FAILURES_EMAIL,
      windowSeconds: data.ADMIN_LOGIN_WINDOW_S,
    },
    totpKey: data.ADMIN_TOTP_KEY === undefined ? null : Buffer.from(data.ADMIN_TOTP_KEY, 'hex'),
    s3,
    uploadProxyBase:
      data.ADMIN_UPLOAD_PROXY_BASE === undefined
        ? null
        : data.ADMIN_UPLOAD_PROXY_BASE.replace(/\/+$/, ''),
  };
}
