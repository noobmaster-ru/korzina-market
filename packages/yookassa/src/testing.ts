import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { YooPayment, YooRefund } from './schemas.ts';

// Подменный сервер ЮKassa API v3 для тестов api и worker (PLAN §18 п. 5 — те же сценарии без
// сети): платежи и возвраты с Idempotence-Key, оплата и отмена по команде теста, исход
// автосписаний, сбои по заказу (HTTP-ошибка или обрыв). Не проверяет всё, что проверяет
// настоящая ЮKassa, — только то, на что опирается наш код.

export interface FakeYooKassaRequest {
  readonly method: string;
  readonly path: string;
  readonly idempotenceKey: string | null;
  readonly body: unknown;
}

export type FakeFailure = { readonly status: number; readonly code?: string } | 'disconnect';

export type AutopayOutcome =
  | 'succeeded'
  | 'pending'
  | { readonly reason: string; readonly party?: string };

export interface FakeYooKassa {
  /** Базовый адрес API: `http://127.0.0.1:<порт>/v3`. */
  readonly apiUrl: string;
  readonly shopId: string;
  readonly secretKey: string;
  readonly requests: FakeYooKassaRequest[];
  readonly payments: Map<string, YooPayment>;
  readonly refunds: Map<string, YooRefund>;
  /** Плательщик оплатил: pending → succeeded; `saved` — способ сохранён для автосписаний. */
  succeed(
    id: string,
    options?: { readonly saved?: boolean; readonly methodId?: string; readonly capturedAt?: Date },
  ): YooPayment;
  /** Платёж отменён: истёк, отказ банка… */
  cancel(id: string, reason?: string, party?: string): YooPayment;
  /** Исход следующих автосписаний (`payment_method_id`). По умолчанию — succeeded. */
  setAutopayOutcome(outcome: AutopayOutcome): void;
  /** Следующие `times` запросов — сбой. */
  failNext(failure: FakeFailure, times?: number): void;
  close(): Promise<void>;
}

export interface FakeYooKassaOptions {
  readonly now?: () => Date;
}

const CARD = {
  first6: '555555',
  last4: '4477',
  expiry_month: '12',
  expiry_year: '2030',
  card_type: 'MasterCard',
} as const;

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? null : JSON.parse(text);
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function error(response: ServerResponse, status: number, code: string, description = code): void {
  send(response, status, { type: 'error', id: randomUUID(), code, description });
}

export async function createFakeYooKassa(options: FakeYooKassaOptions = {}): Promise<FakeYooKassa> {
  const now = options.now ?? (() => new Date());
  const shopId = '123456';
  const secretKey = `test_${randomUUID()}`;
  const authorization = `Basic ${Buffer.from(`${shopId}:${secretKey}`).toString('base64')}`;
  const requests: FakeYooKassaRequest[] = [];
  const payments = new Map<string, YooPayment>();
  const refunds = new Map<string, YooRefund>();
  const byKey = new Map<string, { readonly kind: 'payment' | 'refund'; readonly id: string }>();
  const failures: FakeFailure[] = [];
  let autopay: AutopayOutcome = 'succeeded';

  const update = (id: string, patch: Partial<YooPayment>): YooPayment => {
    const payment = payments.get(id);
    if (payment === undefined) throw new Error(`fake ЮKassa: нет платежа ${id}`);
    const next = { ...payment, ...patch } as YooPayment;
    payments.set(id, next);
    return next;
  };

  const createPayment = (body: Record<string, unknown>): YooPayment => {
    const id = `2${randomUUID().slice(1)}`;
    const base = {
      id,
      paid: false,
      amount: body.amount as YooPayment['amount'],
      created_at: now().toISOString(),
      description: body.description as string | undefined,
      metadata: body.metadata as Record<string, string> | undefined,
      test: true,
      refundable: false,
    };
    const methodId = body.payment_method_id as string | undefined;
    if (methodId === undefined) {
      const payment: YooPayment = {
        ...base,
        status: 'pending',
        confirmation: {
          type: 'redirect',
          confirmation_url: `https://yoomoney.ru/checkout/payments/v2/contract?orderId=${id}`,
          return_url: (body.confirmation as { return_url?: string } | undefined)?.return_url,
        },
      };
      payments.set(id, payment);
      return payment;
    }
    const method = { type: 'bank_card', id: methodId, saved: true, card: CARD };
    const payment: YooPayment =
      autopay === 'succeeded'
        ? {
            ...base,
            status: 'succeeded',
            paid: true,
            captured_at: now().toISOString(),
            payment_method: method,
          }
        : autopay === 'pending'
          ? { ...base, status: 'pending', payment_method: method }
          : {
              ...base,
              status: 'canceled',
              payment_method: method,
              cancellation_details: {
                party: autopay.party ?? 'payment_network',
                reason: autopay.reason,
              },
            };
    payments.set(id, payment);
    return payment;
  };

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://fake');
      const idempotenceKey = (request.headers['idempotence-key'] as string | undefined) ?? null;
      const body = request.method === 'POST' ? await readJson(request) : null;
      requests.push({
        method: request.method ?? '',
        path: url.pathname + url.search,
        idempotenceKey,
        body,
      });

      const failure = failures.shift();
      if (failure === 'disconnect') {
        request.socket.destroy();
        return;
      }
      if (failure !== undefined) {
        error(response, failure.status, failure.code ?? 'internal_server_error');
        return;
      }
      if (request.headers.authorization !== authorization) {
        error(response, 401, 'invalid_credentials');
        return;
      }

      const path = url.pathname.replace(/^\/v3/, '');
      if (request.method === 'POST' && (path === '/payments' || path === '/refunds')) {
        if (idempotenceKey === null) {
          error(response, 400, 'invalid_request', 'Idempotence-Key обязателен');
          return;
        }
        const seen = byKey.get(idempotenceKey);
        if (seen !== undefined) {
          send(response, 200, (seen.kind === 'payment' ? payments : refunds).get(seen.id));
          return;
        }
        const data = (body ?? {}) as Record<string, unknown>;
        if (path === '/payments') {
          const payment = createPayment(data);
          byKey.set(idempotenceKey, { kind: 'payment', id: payment.id });
          send(response, 200, payment);
          return;
        }
        const payment = payments.get(String(data.payment_id));
        if (payment === undefined || payment.status !== 'succeeded') {
          error(response, 400, 'invalid_request', 'Платёж нельзя вернуть');
          return;
        }
        const refund: YooRefund = {
          id: `r${randomUUID().slice(1)}`,
          payment_id: payment.id,
          status: 'succeeded',
          amount: data.amount as YooRefund['amount'],
          created_at: now().toISOString(),
        };
        refunds.set(refund.id, refund);
        byKey.set(idempotenceKey, { kind: 'refund', id: refund.id });
        update(payment.id, { refunded_amount: refund.amount });
        send(response, 200, refund);
        return;
      }
      if (request.method === 'GET' && path === '/payments') {
        const gte = Date.parse(url.searchParams.get('created_at.gte') ?? '1970-01-01T00:00:00Z');
        const ltParam = url.searchParams.get('created_at.lt');
        const lt = ltParam === null ? Number.POSITIVE_INFINITY : Date.parse(ltParam);
        const items = [...payments.values()].filter((payment) => {
          const created = Date.parse(payment.created_at);
          return created >= gte && created < lt;
        });
        const limit = Number(url.searchParams.get('limit') ?? '100');
        const offset = Number(url.searchParams.get('cursor') ?? '0');
        const page = items.slice(offset, offset + limit);
        send(response, 200, {
          type: 'list',
          items: page,
          ...(offset + limit < items.length ? { next_cursor: String(offset + limit) } : {}),
        });
        return;
      }
      const match = /^\/(payments|refunds)\/([^/]+)$/.exec(path);
      if (request.method === 'GET' && match !== null) {
        const found =
          match[1] === 'payments' ? payments.get(match[2] ?? '') : refunds.get(match[2] ?? '');
        if (found === undefined) error(response, 404, 'not_found');
        else send(response, 200, found);
        return;
      }
      error(response, 404, 'not_found');
    })().catch((err: unknown) => {
      error(response, 500, 'internal_server_error', String(err));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    apiUrl: `http://127.0.0.1:${port}/v3`,
    shopId,
    secretKey,
    requests,
    payments,
    refunds,
    succeed(id, succeedOptions = {}) {
      const saved = succeedOptions.saved ?? true;
      return update(id, {
        status: 'succeeded',
        paid: true,
        captured_at: (succeedOptions.capturedAt ?? now()).toISOString(),
        payment_method: {
          type: 'bank_card',
          id: succeedOptions.methodId ?? `pm-${id}`,
          saved,
          card: CARD,
        },
      });
    },
    cancel(id, reason = 'expired_on_confirmation', party = 'yoo_money') {
      return update(id, { status: 'canceled', cancellation_details: { party, reason } });
    },
    setAutopayOutcome(outcome) {
      autopay = outcome;
    },
    failNext(failure, times = 1) {
      for (let i = 0; i < times; i += 1) failures.push(failure);
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
