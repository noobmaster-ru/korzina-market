import { z } from 'zod';

/**
 * Коды ошибок API. Один код — один HTTP-статус (`ERROR_HTTP_STATUS`).
 * - `init_data_invalid` / `init_data_expired` — только bootstrap (§6.1): подпись не сошлась
 *   или `auth_date` старше порога;
 * - `unauthorized` — нет или истекла сессия; клиент молча повторяет bootstrap (§6.1 п. 3);
 * - `payment_required` — зарезервирован под 402 с данными шторки оплаты (§6.2, правило paywall 5);
 * - `rate_limited` — зарезервирован под лимиты по `users.id` (§6.4, этап 1.4).
 */
export const ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'init_data_invalid',
  'init_data_expired',
  'payment_required',
  'not_found',
  'rate_limited',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_HTTP_STATUS = {
  bad_request: 400,
  unauthorized: 401,
  init_data_invalid: 401,
  init_data_expired: 401,
  payment_required: 402,
  not_found: 404,
  rate_limited: 429,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

export const errorCodeSchema = z.enum(ERROR_CODES);

/**
 * Единый формат ошибки: `{ error: { code, message } }`. `message` — для логов и отладки,
 * пользователю не показывается: тексты UI берутся из TEXTS.md по `code`.
 * Ответ 402 расширит эту схему данными для шторки оплаты (цены ₽ и ⭐, способы оплаты,
 * нужна ли форма email — §6.2) на этапах 1.4 и 5.
 */
export const errorResponseSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export function errorBody(code: ErrorCode, message: string): ErrorResponse {
  return { error: { code, message } };
}
