import pino from 'pino';
import type { LogLevel } from './config.ts';

export type Logger = pino.Logger;

export const REDACTED = '[REDACTED]';

/**
 * initData, токены и email в логи не попадают (§13.4). Пути покрывают заголовки, если их
 * когда-нибудь залогируют целиком, и поля с этими именами до двух уровней вложенности.
 * Redaction работает только для полей объекта — секреты в текст сообщения не подставляем.
 */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'authorization',
  'initData',
  'initDataRaw',
  'token',
  'botToken',
  'email',
  '*.authorization',
  '*.initData',
  '*.initDataRaw',
  '*.token',
  '*.botToken',
  '*.email',
  '*.*.token',
  // Админка (§11, §15): cookie сессии в ответе, пароль, код TOTP и секреты входа.
  'res.headers["set-cookie"]',
  'headers["set-cookie"]',
  'cookie',
  'password',
  'password_hash',
  'totp',
  'totp_secret',
  'totpSecret',
  '*.cookie',
  '*.password',
  '*.password_hash',
  '*.totp',
  '*.totp_secret',
  '*.totpSecret',
];

// Параметры запроса с секретами: `t` — одноразовый токен редиректора оплаты `/pay/checkout?t=`
// (§6.2); initData и токены в URL клиент не кладёт, но если положит — в лог они не попадут.
const SENSITIVE_QUERY_KEYS = new Set(['t', 'token', 'initdata', 'tgwebappdata', 'shareid']);

export function redactUrl(url: string): string {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return url;
  const params = new URLSearchParams(url.slice(queryStart + 1));
  let changed = false;
  for (const key of new Set(params.keys())) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      params.set(key, REDACTED);
      changed = true;
    }
  }
  return changed ? `${url.slice(0, queryStart)}?${params.toString()}` : url;
}

interface LoggedRequest {
  readonly method: string;
  readonly url: string;
  readonly host?: string;
  readonly ip?: string;
}

// Заменяет сериализатор `req` Fastify (он ставит свой, но сериализаторы экземпляра
// приоритетнее): те же поля, но URL без секретов из query.
function serializeRequest(req: LoggedRequest) {
  return { method: req.method, url: redactUrl(req.url), host: req.host, remoteAddress: req.ip };
}

export interface CreateLoggerOptions {
  readonly level: LogLevel;
  readonly name?: string;
  /** Куда писать; по умолчанию stdout (JSON → Loki, §13.4). В тестах — буфер. */
  readonly destination?: pino.DestinationStream;
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const pinoOptions: pino.LoggerOptions = {
    name: options.name ?? 'api',
    level: options.level,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    serializers: { req: serializeRequest },
  };
  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}
