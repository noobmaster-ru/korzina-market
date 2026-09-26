import { redactBotToken, sanitizeError } from '@tema/telegram';
import pino from 'pino';
import type { LogLevel } from './config.ts';

export type Logger = pino.Logger;

export interface CreateLoggerOptions {
  readonly level: LogLevel;
  /** Токен бота: вычищается из каждой строки лога (§13.2, §13.4). */
  readonly botToken: string;
  /** Поток вывода; по умолчанию stdout. Для тестов — буфер в памяти. */
  readonly destination?: pino.DestinationStream;
}

/**
 * JSON-логи в stdout, дальше их собирает Loki (§13.4).
 *
 * Токен защищён в два слоя. Сериализатор `err` чистит ошибки grammY: в `HttpError.error`,
 * сообщениях и стеках бывает URL `/bot<token>/…`. Хук `streamWrite` — последний рубеж:
 * через `redactBotToken` проходит каждая готовая строка, что бы в неё ни попало.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const { botToken } = options;
  return pino(
    {
      name: 'bot',
      level: options.level,
      serializers: {
        err: (error: unknown) => serializeError(error, botToken),
      },
      hooks: {
        streamWrite: (line) => redactBotToken(line, botToken),
      },
    },
    // Синхронная запись: fatal перед process.exit(1) не должен потеряться.
    options.destination ?? pino.destination({ dest: 1, sync: true }),
  );
}

const MAX_NESTED_DEPTH = 3;

type SerializedError = ReturnType<typeof pino.stdSerializers.err> & Record<string, unknown>;

/**
 * Ошибка для лога без токена и без `payload` запроса (там данные пользователей).
 * Оставляем поля, по которым разбирают инциденты: `method`, `error_code`, `description`,
 * `parameters` у GrammyError и вложенную сетевую ошибку `error` у HttpError.
 */
export function serializeError(error: unknown, botToken: string, depth = 0): SerializedError {
  const safe = sanitizeError(error, botToken);
  const out = pino.stdSerializers.err(safe) as SerializedError;
  if (typeof error !== 'object' || error === null) {
    return out;
  }
  // Копия — простой Error, а std-сериализатор берёт type из конструктора: возвращаем имя класса.
  out.type = safe.name;
  const source = error as Record<string, unknown>;
  if (typeof source.method === 'string') {
    out.method = source.method;
  }
  if (typeof source.error_code === 'number') {
    out.error_code = source.error_code;
  }
  if (typeof source.description === 'string') {
    out.description = redactBotToken(source.description, botToken);
  }
  if (typeof source.parameters === 'object' && source.parameters !== null) {
    // retry_after и migrate_to_chat_id: числа, секретов нет.
    out.parameters = source.parameters;
  }
  if (source.error !== undefined && depth < MAX_NESTED_DEPTH) {
    out.error = serializeError(source.error, botToken, depth + 1);
  }
  return out;
}
