import { type ExternalId, toExternalId } from '@tema/platform';
import { parseApiRoots } from '@tema/telegram';
import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

/** Формат токена BotFather: `<id бота>:<секрет>`. Тот же, что ловит `redactBotToken`. */
const BOT_TOKEN_PATTERN = /^\d{5,}:[\w-]{30,}$/;

/** Короткий секрет ретранслятора легко перебрать: Caddy сравнивает его как есть (§13.2). */
const MIN_RELAY_SECRET_LENGTH = 16;

const TELEGRAM_API_HOST = 'api.telegram.org';

// `KEY=` в .env даёт пустую строку — считаем её отсутствием значения.
const emptyAsUndefined = (value: unknown): unknown => (value === '' ? undefined : value);
const optionalString = z.preprocess(emptyAsUndefined, z.string().optional());

const envSchema = z.object({
  NODE_ENV: z.preprocess(emptyAsUndefined, z.enum(NODE_ENVS).default('development')),
  LOG_LEVEL: z.preprocess(emptyAsUndefined, z.enum(LOG_LEVELS).default('info')),
  // Сообщения об ошибках задаём сами: значение секрета в текст ошибки не попадает.
  BOT_TOKEN: z.preprocess(
    emptyAsUndefined,
    z
      .string({ error: 'не задан — токен тестового бота из BotFather' })
      .regex(BOT_TOKEN_PATTERN, { error: 'не похож на токен BotFather (<id>:<секрет>)' }),
  ),
  TG_API_ROOTS: z.preprocess(
    emptyAsUndefined,
    z.string({ error: 'не задан — корни Bot API через запятую (PLAN §13.2)' }),
  ),
  TG_RELAY_SECRET: optionalString.refine(
    (value) => value === undefined || value.length >= MIN_RELAY_SECRET_LENGTH,
    { error: `короче ${MIN_RELAY_SECRET_LENGTH} символов` },
  ),
  // Пользователи, триал и задачи outbox (§7.2, §7.3): сообщения отправляет worker.
  DATABASE_URL: z.preprocess(
    emptyAsUndefined,
    z.url({ protocol: /^postgres(ql)?$/, error: 'нужен postgres:// URL (DATABASE_URL)' }),
  ),
  // Дедупликация апдейтов по update_id (§7.1).
  VALKEY_URL: z.preprocess(
    emptyAsUndefined,
    z.url({ protocol: /^rediss?$/, error: 'нужен redis:// URL (VALKEY_URL)' }),
  ),
  // Закрытый канал (§7.4): вход по ссылке бота — задача channel.revoke. Пусто — канал выключен.
  TG_CHANNEL_ID: optionalString.refine(
    (value) => value === undefined || /^-[1-9]\d{0,14}$/.test(value),
    {
      error: 'ожидается id канала, например -1001234567890',
    },
  ),
  // Файл-пульс для Docker HEALTHCHECK (в образе /tmp/tema-health); в dev не задан.
  HEALTH_FILE: optionalString,
});

export interface BotConfig {
  readonly nodeEnv: NodeEnv;
  readonly logLevel: LogLevel;
  readonly botToken: string;
  /** Корни Bot API по убыванию приоритета: ретранслятор NL, затем запасной (§13.2). */
  readonly apiRoots: readonly string[];
  /** Секрет заголовка X-Relay-Key; `undefined` — заголовок не шлём (прямой доступ в dev). */
  readonly relaySecret: string | undefined;
  readonly databaseUrl: string;
  readonly valkeyUrl: string;
  /** Закрытый канал (TG_CHANNEL_ID); `undefined` — выключен, апдейты канала не обрабатываем. */
  readonly channelId: ExternalId | undefined;
  /** Куда писать пульс healthcheck (см. health-file.ts); `undefined` — не писать. */
  readonly healthFile: string | undefined;
}

/**
 * Читает и валидирует окружение бота. В тексте ошибки только имена переменных и причины,
 * без значений: `BOT_TOKEN`, `TG_RELAY_SECRET` и пароли в URL БД и Valkey — секреты (§13.4).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некорректное окружение apps/bot:\n${z.prettifyError(parsed.error)}`);
  }
  const data = parsed.data;

  let apiRoots: string[];
  try {
    // http:// разрешён только для loopback вне прода: локальный фейковый Bot API в тестах.
    apiRoots = parseApiRoots(data.TG_API_ROOTS, {
      allowLoopbackHttp: data.NODE_ENV !== 'production',
    });
  } catch (error) {
    // Текст ошибки parseApiRoots уже без токена.
    throw new Error(`Некорректное окружение apps/bot:\n✖ ${(error as Error).message}`);
  }

  // Ретранслятор без секрета отвечает 403 (§13.2). В проде это ошибка конфигурации, а не сети.
  const needsSecret = apiRoots.some((root) => new URL(root).hostname !== TELEGRAM_API_HOST);
  if (data.NODE_ENV === 'production' && needsSecret && data.TG_RELAY_SECRET === undefined) {
    throw new Error(
      'Некорректное окружение apps/bot:\n✖ TG_RELAY_SECRET не задан, а в TG_API_ROOTS есть ретранслятор',
    );
  }

  return {
    nodeEnv: data.NODE_ENV,
    logLevel: data.LOG_LEVEL,
    botToken: data.BOT_TOKEN,
    apiRoots,
    relaySecret: data.TG_RELAY_SECRET,
    databaseUrl: data.DATABASE_URL,
    valkeyUrl: data.VALKEY_URL,
    channelId: data.TG_CHANNEL_ID === undefined ? undefined : toExternalId(data.TG_CHANNEL_ID),
    healthFile: data.HEALTH_FILE,
  };
}
