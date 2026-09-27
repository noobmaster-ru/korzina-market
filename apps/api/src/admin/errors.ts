import { type ErrorResponse, errorBody } from '@tema/contracts';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { ApiError, toErrorResponse } from '../errors.ts';

// Ошибки маршрутов админки. Формат тот же `{ error: { code, message, fields? } }`, что и у
// Mini App (src/errors.ts), но с `fields` — ошибками полей формы для Refine (useForm
// раскладывает их по полям): из CatalogWriter (`CatalogWriteError.fields`), из своих
// проверок admin API и из схем запроса (`/old_price_rub` → `old_price_rub`,
// `/contacts/0/value` → `contacts.0.value`). Обработчик ставится на каждый маршрут админки
// (опция `errorHandler`), общий обработчик приложения не меняется.

/** Ожидаемая ошибка admin API с полями формы. */
export class AdminApiError extends ApiError {
  readonly fields: Readonly<Record<string, string>> | undefined;

  constructor(code: ApiError['code'], message: string, fields?: Readonly<Record<string, string>>) {
    super(code, message);
    this.fields = fields;
  }
}

function fieldsOf(error: unknown): Readonly<Record<string, string>> | undefined {
  const fields: unknown = (error as { fields?: unknown }).fields;
  if (fields === null || typeof fields !== 'object') return undefined;
  const entries = Object.entries(fields).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Путь ошибки схемы → имя поля формы (первая ошибка на поле). */
function validationFields(
  validation: readonly { readonly instancePath: string; readonly message?: string | undefined }[],
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of validation) {
    const field = issue.instancePath.replace(/^\//, '').replaceAll('/', '.') || '_';
    fields[field] ??= issue.message ?? 'неверное значение';
  }
  return fields;
}

export function toAdminErrorResponse(error: unknown): { status: number; body: ErrorResponse } {
  if (error instanceof ApiError) {
    const { status, body } = toErrorResponse(error);
    const fields = fieldsOf(error);
    return {
      status,
      body: fields ? errorBody(body.error.code, body.error.message, fields) : body,
    };
  }
  if (hasZodFastifySchemaValidationErrors(error)) {
    return {
      status: 400,
      body: errorBody(
        'bad_request',
        'Запрос не соответствует схеме',
        validationFields(error.validation),
      ),
    };
  }
  return toErrorResponse(error);
}

/** `errorHandler` маршрута админки: как общий (src/errors.ts), плюс `fields`. */
export function adminErrorHandler(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const { status, body } = toAdminErrorResponse(error);
  if (status >= 500) {
    request.log.error({ err: error }, 'необработанная ошибка');
  } else {
    request.log.info({ code: body.error.code }, body.error.message);
  }
  void reply.code(status).send(body);
}
