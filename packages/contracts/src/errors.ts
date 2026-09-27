import { z } from 'zod';

/**
 * Коды ошибок API. Один код — один HTTP-статус (`ERROR_HTTP_STATUS`).
 * - `init_data_invalid` / `init_data_expired` — только bootstrap (§6.1): подпись не сошлась
 *   или `auth_date` старше порога;
 * - `unauthorized` — нет или истекла сессия; клиент молча повторяет bootstrap (§6.1 п. 3);
 * - `invalid_credentials` — вход в админку: неверные email, пароль или TOTP (§11); причину
 *   не уточняем, чтобы не подсказывать перебору;
 * - `payment_required` — 402 с данными шторки оплаты (`paymentRequiredResponseSchema`,
 *   §6.2, правило paywall 5);
 * - `forbidden` — роль админки не подходит для действия (§11);
 * - `conflict` — нарушена целостность: дубль (email админа), удаление записи, на которую
 *   ссылаются (категория с товарами), параллельная правка;
 * - `rate_limited` — лимиты по `users.id` (§6.4).
 */
export const ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'init_data_invalid',
  'init_data_expired',
  'invalid_credentials',
  'payment_required',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_HTTP_STATUS = {
  bad_request: 400,
  unauthorized: 401,
  init_data_invalid: 401,
  init_data_expired: 401,
  invalid_credentials: 401,
  payment_required: 402,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

export const errorCodeSchema = z.enum(ERROR_CODES);

/**
 * Единый формат ошибки: `{ error: { code, message, fields? } }`. `message` — для логов и
 * отладки, пользователю не показывается: тексты UI берутся из TEXTS.md по `code`.
 * `fields` — ошибки отдельных полей формы админки (`bad_request`, `conflict`): имя поля в
 * snake_case → текст для модератора.
 * Ответ 402 — отдельная схема `paymentRequiredResponseSchema` (paywall.ts): тот же `error`
 * плюс данные шторки оплаты.
 */
export const errorResponseSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export function errorBody(
  code: ErrorCode,
  message: string,
  fields?: Readonly<Record<string, string>>,
): ErrorResponse {
  return fields === undefined
    ? { error: { code, message } }
    : { error: { code, message, fields: { ...fields } } };
}

/**
 * Типовые ошибки маршрута с сессией (§6.1 п. 3, §6.4): схема запроса (400), нет сессии (401),
 * лимит (429), сбой (500). 404 и 402 маршрут добавляет сам, если они возможны.
 */
export const sessionErrorResponses = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  429: errorResponseSchema,
  500: errorResponseSchema,
} as const;
