import { basketEnabled } from '@tema/marketplaces/basket-service';
import { type SearchConfig, searchConfig } from '@tema/marketplaces/service';
import { type ExternalId, toExternalId } from '@tema/platform';
import type { ImgproxyConfig, S3Config } from '@tema/storage';
import { parseApiRoots } from '@tema/telegram';
import { type YooKassaConfig, yookassaConfigFromEnv } from '@tema/yookassa';
import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

// `KEY=` в .env даёт пустую строку — считаем её отсутствием значения (как в api и bot).
const emptyAsUndefined = (value: unknown): unknown => (value === '' ? undefined : value);
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyAsUndefined, schema.optional());

const hexSchema = z.string().regex(/^(?:[0-9a-fA-F]{2})+$/, 'ожидается hex-строка');

/** Как у apps/bot: `<id>:<секрет>` из BotFather. */
const BOT_TOKEN_PATTERN = /^\d{5,}:[\w-]{30,}$/;
/** Как у apps/bot: секрет ретранслятора (§13.2). */
const MIN_RELAY_SECRET_LENGTH = 32;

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
    // Ключ: чтение uploads/, запись images/ и avatars/, удаление в avatars/ (avatars.cleanup) —
    // sops, infra/secrets.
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

    // ─── avatars.fetch (§5.4, §10): Bot API через ретранслятор, как у apps/bot ───
    // Включается BOT_TOKEN (и нужен S3). Значения секретов в текст ошибки не попадают.
    NODE_ENV: optional(z.enum(['development', 'test', 'production'])),
    BOT_TOKEN: optional(
      z.string().regex(BOT_TOKEN_PATTERN, { error: 'не похож на токен BotFather (<id>:<секрет>)' }),
    ),
    TG_API_ROOTS: optional(z.string()),
    TG_RELAY_SECRET: optional(
      z
        .string()
        .min(MIN_RELAY_SECRET_LENGTH, { error: `короче ${MIN_RELAY_SECRET_LENGTH} символов` }),
    ),
    // ─── bot.profile_sync (§5.2, §7.1): профиль бота в Telegram ───
    // Описание, команды и кнопку меню пишет только worker с BOT_PROFILE_SYNC=true (compose
    // staging и прод): локальный worker с токеном staging-бота не должен менять его профиль.
    BOT_PROFILE_SYNC: optional(z.enum(['true', 'false'])),
    // URL Mini App для кнопки меню и кнопок сообщений, с `?v=<build>` против залипания старой
    // версии (§5.2).
    MINIAPP_URL: optional(z.url({ protocol: /^https$/, error: 'нужен https:// URL Mini App' })),

    // ─── Закрытый канал (§7.4): ссылки, вход, удаление. Включается TG_CHANNEL_ID (и BOT_TOKEN) ───
    // id канала — отрицательный (`-100…`); бот — его администратор с правами «Добавление
    // участников» и «Блокировка» (ранбук infra/deploy/README.md, «Закрытый канал»).
    TG_CHANNEL_ID: optional(
      z
        .string()
        .regex(/^-[1-9]\d{0,14}$/, { error: 'ожидается id канала, например -1001234567890' }),
    ),

    // ─── outbox.dispatch (§7.2, §7.3): сообщения бота ───
    // Общий лимитер отправки — в Valkey; ссылки на оферту и политику ПД — на лендинге домена.
    VALKEY_URL: optional(z.url({ protocol: /^rediss?$/ })),
    APP_DOMAIN: optional(
      // Без схемы и пути; в dev — `localhost` (.env.example).
      z.string().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i, {
        error: 'ожидается домен, например seller-watcher.ru',
      }),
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
    if (env.BOT_TOKEN !== undefined && env.TG_API_ROOTS === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['TG_API_ROOTS'],
        message: 'обязателен при заданном BOT_TOKEN — корни Bot API через запятую (PLAN §13.2)',
      });
    }
    if (env.BOT_PROFILE_SYNC === 'true') {
      for (const name of ['BOT_TOKEN', 'MINIAPP_URL'] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'обязателен при BOT_PROFILE_SYNC=true',
          });
        }
      }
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

/**
 * Сообщения бота (`outbox.dispatch`, `bot.faq`): лимитер в Valkey, кнопки Mini App, ссылки на
 * документы лендинга. Отправляет их Bot API из `TelegramConfig`.
 */
export interface MessagingConfig {
  readonly valkeyUrl: string;
  /** URL Mini App с `?v=<build>` для кнопок web_app (§5.2). */
  readonly miniAppUrl: string;
  /** Домен лендинга: `https://<домен>/offer`, `/privacy` (решение заказчика 29.09.2026). */
  readonly appDomain: string;
}

/** Закрытый канал (§7.4): `channel.invite`, `channel.kick`, `channel.revoke`. */
export interface ChannelConfig {
  /** id канала в Telegram (TG_CHANNEL_ID). */
  readonly chatId: ExternalId;
}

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

/** Bot API для задач worker (фото профиля, профиль бота): токен и корни, как у apps/bot (§13.2). */
export interface TelegramConfig {
  readonly botToken: string;
  /** Корни по убыванию приоритета: ретранслятор NL, затем запасной. */
  readonly apiRoots: readonly string[];
  /** Секрет заголовка X-Relay-Key; `undefined` — прямой доступ (dev). */
  readonly relaySecret: string | undefined;
  /**
   * `bot.profile_sync`: URL Mini App для кнопки меню. `undefined` — синхронизация профиля бота
   * выключена (BOT_PROFILE_SYNC не `true`): задачи ждут в очереди.
   */
  readonly profileSync: { readonly miniAppUrl: string } | undefined;
}

export interface WorkerConfig {
  basketSearch?: boolean;
  marketplace?: SearchConfig;
  marketplaceValkeyUrl?: string;
  databaseUrl: string;
  logLevel: LogLevel;
  /** Куда писать пульс healthcheck (см. health-file.ts); `undefined` — не писать. */
  healthFile: string | undefined;
  /**
   * Bot API (`avatars.fetch`, §5.4). `undefined` — BOT_TOKEN не задан: обработчик фото не
   * регистрируется, задачи ждут в очереди.
   */
  telegram: TelegramConfig | undefined;
  /**
   * `images.process` (§10). `undefined` — S3 не настроен: обработчик не регистрируется,
   * задачи ждут в очереди, пока worker не запустят с S3.
   */
  images: ImagesConfig | undefined;
  /** Почему `images` нет — для предупреждения при старте. */
  imagesDisabledReason?: string;
  /**
   * Сообщения бота. `undefined` — не хватает BOT_TOKEN, VALKEY_URL, MINIAPP_URL или APP_DOMAIN:
   * обработчики не регистрируются, сообщения ждут в очереди.
   */
  messaging?: MessagingConfig | undefined;
  /** Почему `messaging` нет — для предупреждения при старте. */
  messagingDisabledReason?: string;
  /**
   * Закрытый канал. `undefined` — не задан TG_CHANNEL_ID или BOT_TOKEN: обработчики не
   * регистрируются, задачи канала ждут в очереди.
   */
  channel?: ChannelConfig | undefined;
  /** Почему `channel` нет — для предупреждения при старте. */
  channelDisabledReason?: string;
  /**
   * ЮKassa (§8.3, этап 5.2): ссылки в боте, уведомления, сверки. `undefined` — не задан
   * YOOKASSA_SHOP_ID: обработчики не регистрируются, задачи ждут в очереди.
   */
  yookassa?: YooKassaConfig | undefined;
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
  let telegram: TelegramConfig | undefined;
  if (data.BOT_TOKEN !== undefined && data.TG_API_ROOTS !== undefined) {
    try {
      telegram = {
        botToken: data.BOT_TOKEN,
        // http:// — только loopback вне прода (фейковый Bot API в тестах), как у apps/bot.
        apiRoots: parseApiRoots(data.TG_API_ROOTS, {
          allowLoopbackHttp: data.NODE_ENV !== 'production',
        }),
        relaySecret: data.TG_RELAY_SECRET,
        profileSync:
          data.BOT_PROFILE_SYNC === 'true' && data.MINIAPP_URL !== undefined
            ? { miniAppUrl: data.MINIAPP_URL }
            : undefined,
      };
    } catch (error) {
      // Текст ошибки parseApiRoots уже без токена.
      throw new Error(`Некорректное окружение apps/worker:\n✖ ${(error as Error).message}`);
    }
  }
  const missing = [
    ['BOT_TOKEN', telegram],
    ['VALKEY_URL', data.VALKEY_URL],
    ['MINIAPP_URL', data.MINIAPP_URL],
    ['APP_DOMAIN', data.APP_DOMAIN],
  ].flatMap(([name, value]) => (value === undefined ? [name as string] : []));
  const messaging =
    missing.length === 0 &&
    data.VALKEY_URL !== undefined &&
    data.MINIAPP_URL !== undefined &&
    data.APP_DOMAIN !== undefined
      ? { valkeyUrl: data.VALKEY_URL, miniAppUrl: data.MINIAPP_URL, appDomain: data.APP_DOMAIN }
      : undefined;
  const channelMissing = [
    ['TG_CHANNEL_ID', data.TG_CHANNEL_ID],
    ['BOT_TOKEN', telegram],
  ].flatMap(([name, value]) => (value === undefined ? [name as string] : []));
  const channel =
    telegram !== undefined && data.TG_CHANNEL_ID !== undefined
      ? { chatId: toExternalId(data.TG_CHANNEL_ID) }
      : undefined;
  let yookassa: YooKassaConfig | null;
  try {
    yookassa = yookassaConfigFromEnv(env);
  } catch (error) {
    // Текст ошибки — без значений (ключ магазина).
    throw new Error(`Некорректное окружение apps/worker:\n${(error as Error).message}`);
  }
  const marketplace = searchConfig(env);
  const basketSearch = basketEnabled(env);
  if (basketSearch && (!marketplace.enabled || !marketplace.sources.includes('wildberries')))
    throw new Error('Для BASKET_SEARCH_ENABLED требуется включённый поиск Wildberries');
  if (marketplace.enabled && !data.VALKEY_URL)
    throw new Error('Для MARKETPLACE_SEARCH_ENABLED требуется VALKEY_URL');
  return {
    ...(basketSearch ? { basketSearch } : {}),
    ...(marketplace.enabled ? { marketplace } : {}),
    ...(marketplace.enabled && data.VALKEY_URL ? { marketplaceValkeyUrl: data.VALKEY_URL } : {}),
    databaseUrl: data.DATABASE_URL,
    logLevel: data.LOG_LEVEL,
    healthFile: data.HEALTH_FILE,
    telegram,
    images,
    ...(imagesDisabledReason === undefined ? {} : { imagesDisabledReason }),
    messaging,
    ...(messaging === undefined
      ? { messagingDisabledReason: `не задан ${missing.join(', ')}` }
      : {}),
    channel,
    ...(channel === undefined
      ? { channelDisabledReason: `не задан ${channelMissing.join(', ')}` }
      : {}),
    ...(yookassa === null ? {} : { yookassa }),
  };
}
