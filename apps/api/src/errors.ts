import { ERROR_HTTP_STATUS, type ErrorCode, type ErrorResponse, errorBody } from '@tema/contracts';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import type { App } from './app.ts';

/**
 * Ожидаемая ошибка API: код из контракта, статус — из `ERROR_HTTP_STATUS` (один код — один
 * статус). `message` — для отладки, пользователю его не показывают (тексты UI — по коду).
 */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: ErrorCode;
  readonly statusCode: number;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
  }
}

interface MappedError {
  readonly status: number;
  readonly body: ErrorResponse;
}

function mapped(code: ErrorCode, message: string): MappedError {
  return { status: ERROR_HTTP_STATUS[code], body: errorBody(code, message) };
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' ? status : undefined;
}

/**
 * Любая ошибка → `{ error: { code, message } }` (контракт `errorResponseSchema`).
 * Внутренние детали (текст исключения, SQL) наружу не уходят — только в лог.
 */
export function toErrorResponse(error: unknown): MappedError {
  if (error instanceof ApiError) {
    // Ошибки валидации CatalogWriter несут поля формы (`fields`) — админке они нужны для подсветки.
    const fields = (error as { fields?: Readonly<Record<string, string>> }).fields;
    return { status: error.statusCode, body: errorBody(error.code, error.message, fields) };
  }
  if (hasZodFastifySchemaValidationErrors(error)) {
    return mapped('bad_request', 'Запрос не соответствует схеме');
  }
  const status = statusOf(error);
  if (status === 404) return mapped('not_found', 'Не найдено');
  if (status === 429) return mapped('rate_limited', 'Слишком много запросов');
  // Прочие 4xx Fastify (битый JSON, 413, 415…): в контракте для них один код.
  if (status !== undefined && status >= 400 && status < 500) {
    return mapped('bad_request', (error as Error).message);
  }
  return mapped('internal', 'Внутренняя ошибка сервера');
}

export function installErrorHandlers(app: App): void {
  app.setErrorHandler((error, request, reply) => {
    const { status, body } = toErrorResponse(error);
    if (status >= 500) {
      request.log.error({ err: error }, 'необработанная ошибка');
    } else {
      request.log.info({ code: body.error.code }, body.error.message);
    }
    return reply.code(status).send(body);
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(errorBody('not_found', 'Маршрут не найден')),
  );
}
