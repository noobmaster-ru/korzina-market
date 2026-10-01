import type { z } from 'zod';
import {
  type YooAmount,
  type YooPayment,
  type YooRefund,
  yooErrorSchema,
  yooPaymentListSchema,
  yooPaymentSchema,
  yooProcessingSchema,
  yooRefundSchema,
} from './schemas.ts';

// Клиент ЮKassa API v3 (PLAN §8.3): платежи, возвраты, список платежей для сверки.
// - Аутентификация — HTTP Basic «shopId:секретный ключ». Ключ не попадает ни в ошибки, ни в лог.
// - POST — с `Idempotence-Key`: при сетевой ошибке, таймауте, 5xx, 429 и ответе 202 «ещё
//   обрабатывается» запрос повторяется с ТЕМ ЖЕ ключом (§8.3 п. 2.3) — ЮKassa вернёт тот же
//   платёж. Повторы исчерпаны — `YooKassaError` с `retriable: true`: задачу повторит pg-boss.
// - 4xx (кроме 429) — ошибка запроса, повторять бессмысленно: `retriable: false`.

export const YOOKASSA_API_URL = 'https://api.yookassa.ru/v3';

export interface YooKassaClientOptions {
  readonly shopId: string;
  readonly secretKey: string;
  /** По умолчанию `YOOKASSA_API_URL`; в тестах — подменный сервер (`src/testing.ts`). */
  readonly apiUrl?: string;
  readonly fetch?: typeof fetch;
  /** Таймаут одного запроса, мс. */
  readonly timeoutMs?: number;
  /** Повторов после первой попытки (временные ошибки). */
  readonly retries?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export class YooKassaError extends Error {
  override readonly name = 'YooKassaError';
  /** HTTP-статус; `null` — ответа не было (сеть, таймаут). */
  readonly status: number | null;
  /** `code` ошибки ЮKassa (`invalid_request`, `not_found`…) или наш (`network`, `bad_response`). */
  readonly code: string;
  /** Временная ошибка: повтор с тем же ключом может помочь. */
  readonly retriable: boolean;

  constructor(message: string, status: number | null, code: string, retriable: boolean) {
    super(message);
    this.status = status;
    this.code = code;
    this.retriable = retriable;
  }
}

/** Чек 54-ФЗ (`receipt`): клиент — email, позиции — услуга (PLAN §8.3 п. 2, §19 п. 2). */
export interface YooReceipt {
  readonly customer: { readonly email: string };
  readonly items: readonly {
    readonly description: string;
    readonly quantity: string;
    readonly amount: YooAmount;
    readonly vat_code: number;
    readonly payment_subject: string;
    readonly payment_mode: string;
  }[];
}

export interface YooCreatePaymentRequest {
  readonly amount: YooAmount;
  readonly capture: true;
  readonly description?: string;
  readonly metadata: Readonly<Record<string, string>>;
  /** Первая оплата: сохранить способ для автосписаний (§8.3 п. 2). */
  readonly save_payment_method?: boolean;
  /** Автосписание по сохранённому способу (`billing.charge_due`, §8.3). */
  readonly payment_method_id?: string;
  /** Только банковская карта при первой оплате (PLAN §19 п. 60). */
  readonly payment_method_data?: { readonly type: 'bank_card' };
  readonly confirmation?: { readonly type: 'redirect'; readonly return_url: string };
  readonly receipt?: YooReceipt;
}

export interface YooCreateRefundRequest {
  readonly payment_id: string;
  readonly amount: YooAmount;
  readonly description?: string;
  /** При «Чеках от ЮKassa» чек возврата обязателен (§8.3 п. 9). */
  readonly receipt?: YooReceipt;
}

export interface YooListPaymentsQuery {
  readonly createdAtGte: Date;
  readonly createdAtLt?: Date;
  readonly cursor?: string;
  /** 1–100, по умолчанию 100. */
  readonly limit?: number;
}

export interface YooKassaClient {
  createPayment(body: YooCreatePaymentRequest, idempotenceKey: string): Promise<YooPayment>;
  getPayment(id: string): Promise<YooPayment>;
  listPayments(
    query: YooListPaymentsQuery,
  ): Promise<{ readonly items: readonly YooPayment[]; readonly nextCursor: string | null }>;
  createRefund(body: YooCreateRefundRequest, idempotenceKey: string): Promise<YooRefund>;
  getRefund(id: string): Promise<YooRefund>;
}

/** Idempotence-Key ЮKassa — не длиннее 64 символов. */
const IDEMPOTENCE_KEY_MAX = 64;
const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 5_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createYooKassaClient(options: YooKassaClientOptions): YooKassaClient {
  const apiUrl = (options.apiUrl ?? YOOKASSA_API_URL).replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const retries = options.retries ?? 3;
  const sleep = options.sleep ?? defaultSleep;
  const authorization = `Basic ${Buffer.from(`${options.shopId}:${options.secretKey}`).toString('base64')}`;

  async function request<T extends z.ZodType>(
    schema: T,
    method: 'GET' | 'POST',
    path: string,
    init: { readonly body?: unknown; readonly idempotenceKey?: string } = {},
  ): Promise<z.infer<T>> {
    if (init.idempotenceKey !== undefined && init.idempotenceKey.length > IDEMPOTENCE_KEY_MAX) {
      throw new YooKassaError('Idempotence-Key длиннее 64 символов', null, 'bad_request', false);
    }
    const headers: Record<string, string> = { authorization, accept: 'application/json' };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    if (init.idempotenceKey !== undefined) headers['idempotence-key'] = init.idempotenceKey;
    const where = `${method} ${path}`;

    let lastError: YooKassaError | null = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      let waitMs = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_MAX_MS);
      let response: Response;
      try {
        response = await doFetch(`${apiUrl}${path}`, {
          method,
          headers,
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        lastError = new YooKassaError(
          `ЮKassa ${where}: нет ответа (${(error as Error).name})`,
          null,
          'network',
          true,
        );
        if (attempt < retries) await sleep(waitMs);
        continue;
      }
      const text = await response.text();
      let json: unknown = null;
      try {
        json = text === '' ? null : JSON.parse(text);
      } catch {
        json = null;
      }
      if (response.status === 202) {
        const processing = yooProcessingSchema.safeParse(json);
        waitMs = processing.success ? (processing.data.retry_after ?? waitMs) : waitMs;
        lastError = new YooKassaError(
          `ЮKassa ${where}: ещё обрабатывается`,
          202,
          'processing',
          true,
        );
        if (attempt < retries) await sleep(waitMs);
        continue;
      }
      if (response.ok) {
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
          throw new YooKassaError(
            `ЮKassa ${where}: неожиданный ответ`,
            response.status,
            'bad_response',
            false,
          );
        }
        return parsed.data;
      }
      const error = yooErrorSchema.safeParse(json);
      const code = error.success ? error.data.code : `http_${response.status}`;
      const description =
        error.success && error.data.description ? `: ${error.data.description}` : '';
      const retriable = response.status >= 500 || response.status === 429;
      lastError = new YooKassaError(
        `ЮKassa ${where}: ${response.status} ${code}${description}`,
        response.status,
        code,
        retriable,
      );
      if (!retriable) throw lastError;
      if (error.success && error.data.retry_after !== undefined) waitMs = error.data.retry_after;
      if (attempt < retries) await sleep(waitMs);
    }
    throw lastError ?? new YooKassaError(`ЮKassa ${where}: не удалось`, null, 'network', true);
  }

  return {
    createPayment: (body, idempotenceKey) =>
      request(yooPaymentSchema, 'POST', '/payments', { body, idempotenceKey }),
    getPayment: (id) => request(yooPaymentSchema, 'GET', `/payments/${encodeURIComponent(id)}`),
    async listPayments(query) {
      const params = new URLSearchParams({
        'created_at.gte': query.createdAtGte.toISOString(),
        limit: String(query.limit ?? 100),
      });
      if (query.createdAtLt !== undefined)
        params.set('created_at.lt', query.createdAtLt.toISOString());
      if (query.cursor !== undefined) params.set('cursor', query.cursor);
      const list = await request(yooPaymentListSchema, 'GET', `/payments?${params}`);
      return { items: list.items, nextCursor: list.next_cursor ?? null };
    },
    createRefund: (body, idempotenceKey) =>
      request(yooRefundSchema, 'POST', '/refunds', { body, idempotenceKey }),
    getRefund: (id) => request(yooRefundSchema, 'GET', `/refunds/${encodeURIComponent(id)}`),
  };
}
