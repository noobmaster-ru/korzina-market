import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildReceipt,
  createIpAllowlist,
  createYooKassaClient,
  DEFAULT_RECEIPT_SETTINGS,
  isYooKassaIp,
  kopecksToValue,
  parseNotification,
  toRemotePayment,
  valueToKopecks,
  type YooKassaClient,
  YooKassaError,
  yookassaProvider,
} from '../src/index.ts';
import { createFakeYooKassa, type FakeYooKassa } from '../src/testing.ts';

// Клиент ЮKassa API v3 (PLAN §8.3) на подменном сервере: идемпотентность, повторы с тем же
// ключом, ошибки, список, возвраты, разбор в RemotePayment, чек, вебхуки.

let fake: FakeYooKassa;
let client: YooKassaClient;
const sleeps: number[] = [];

beforeAll(async () => {
  fake = await createFakeYooKassa();
});

afterAll(async () => {
  await fake?.close();
});

beforeEach(() => {
  sleeps.length = 0;
  client = createYooKassaClient({
    shopId: fake.shopId,
    secretKey: fake.secretKey,
    apiUrl: fake.apiUrl,
    retries: 2,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
});

const BODY = {
  amount: { value: '499.00', currency: 'RUB' },
  capture: true,
  description: 'Подписка Корзина',
  metadata: { payment_row_id: '0192f000-0000-7000-8000-000000000001', kind: 'initial' },
  save_payment_method: true,
  confirmation: { type: 'redirect', return_url: 'https://t.me/tema_bot' },
} as const;

describe('деньги', () => {
  it('копейки ↔ строка ЮKassa', () => {
    expect(kopecksToValue(49_900)).toBe('499.00');
    expect(kopecksToValue(5)).toBe('0.05');
    expect(valueToKopecks('499.00')).toBe(49_900);
    expect(valueToKopecks('499.5')).toBe(49_950);
    expect(valueToKopecks('1')).toBe(100);
    expect(() => valueToKopecks('4,99')).toThrow(RangeError);
    expect(() => kopecksToValue(1.5)).toThrow(RangeError);
  });
});

describe('клиент', () => {
  it('создание с тем же Idempotence-Key — тот же платёж; GET — текущее состояние', async () => {
    const first = await client.createPayment(BODY, 'key-same');
    const again = await client.createPayment(BODY, 'key-same');
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ status: 'pending', paid: false, amount: BODY.amount });
    expect(first.confirmation?.confirmation_url).toContain('yoomoney.ru/checkout');
    fake.succeed(first.id);
    expect((await client.getPayment(first.id)).status).toBe('succeeded');
    expect(fake.requests.at(-3)).toMatchObject({ method: 'POST', idempotenceKey: 'key-same' });
  });

  it('500 и обрыв соединения — повтор с ТЕМ ЖЕ ключом (§8.3 п. 2.3)', async () => {
    const before = fake.requests.length;
    fake.failNext({ status: 500 });
    fake.failNext('disconnect');
    const payment = await client.createPayment(BODY, 'key-retry');
    const attempts = fake.requests.slice(before);
    expect(attempts.map((request) => request.idempotenceKey)).toEqual([
      'key-retry',
      'key-retry',
      'key-retry',
    ]);
    expect(sleeps).toEqual([500, 1000]);
    expect(payment.status).toBe('pending');
  });

  it('повторы кончились — retriable-ошибка (повторит pg-boss); 4xx — сразу и не retriable', async () => {
    fake.failNext({ status: 503 }, 3);
    await expect(client.getPayment('any')).rejects.toMatchObject({
      name: 'YooKassaError',
      status: 503,
      retriable: true,
    });
    await expect(client.getPayment('missing')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      retriable: false,
    });
    const wrong = createYooKassaClient({
      shopId: fake.shopId,
      secretKey: 'wrong',
      apiUrl: fake.apiUrl,
      retries: 0,
    });
    const error = await wrong.getPayment('x').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(YooKassaError);
    expect((error as YooKassaError).code).toBe('invalid_credentials');
    // Секретный ключ в текст ошибки не попадает.
    expect((error as Error).message).not.toContain(fake.secretKey);
    await expect(client.createPayment(BODY, 'k'.repeat(65))).rejects.toMatchObject({
      code: 'bad_request',
    });
  });

  it('202 «ещё обрабатывается» — ждём retry_after и повторяем с тем же ключом', async () => {
    let calls = 0;
    const keys: (string | null)[] = [];
    const fetchStub: typeof fetch = async (_url, init) => {
      calls += 1;
      keys.push(new Headers(init?.headers).get('idempotence-key'));
      if (calls === 1) {
        return new Response(JSON.stringify({ type: 'processing', retry_after: 1800 }), {
          status: 202,
        });
      }
      return new Response(
        JSON.stringify({
          id: 'p-202',
          status: 'pending',
          paid: false,
          amount: BODY.amount,
          created_at: '2026-09-29T12:00:00.000Z',
        }),
        { status: 200 },
      );
    };
    const stubbed = createYooKassaClient({
      shopId: '1',
      secretKey: 's',
      fetch: fetchStub,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect((await stubbed.createPayment(BODY, 'key-202')).id).toBe('p-202');
    expect(keys).toEqual(['key-202', 'key-202']);
    expect(sleeps).toEqual([1800]);
  });

  it('список платежей по времени создания, с курсором', async () => {
    const since = new Date(Date.now() - 60_000);
    const created = [];
    for (let i = 0; i < 3; i += 1) created.push(await client.createPayment(BODY, `key-list-${i}`));
    const ids: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await client.listPayments({
        createdAtGte: since,
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      });
      expect(page.items.length).toBeLessThanOrEqual(2);
      ids.push(...page.items.map((payment) => payment.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor !== undefined);
    expect(pages).toBeGreaterThan(1);
    for (const payment of created) expect(ids).toContain(payment.id);
    expect(await client.listPayments({ createdAtGte: new Date(Date.now() + 60_000) })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('возврат оплаченного платежа', async () => {
    const payment = await client.createPayment(BODY, 'key-refund-payment');
    fake.succeed(payment.id);
    const refund = await client.createRefund(
      { payment_id: payment.id, amount: BODY.amount },
      `refund-${payment.id}`.slice(0, 64),
    );
    expect(refund).toMatchObject({ payment_id: payment.id, status: 'succeeded' });
    expect((await client.getRefund(refund.id)).id).toBe(refund.id);
  });
});

describe('RemotePayment', () => {
  it('оплачен с сохранённой картой: сумма в копейках, строка по metadata, маска', async () => {
    const payment = await client.createPayment(BODY, 'key-remote');
    const paid = fake.succeed(payment.id, { capturedAt: new Date('2026-09-29T12:00:05Z') });
    expect(toRemotePayment(paid)).toEqual({
      provider: 'yookassa',
      providerPaymentId: payment.id,
      status: 'succeeded',
      amount: { amount: 49_900, currency: 'RUB' },
      paymentRowId: BODY.metadata.payment_row_id,
      paidAt: new Date('2026-09-29T12:00:05Z'),
      savedPaymentMethod: {
        id: `pm-${payment.id}`,
        type: 'bank_card',
        cardFirst6: '555555',
        cardLast4: '4477',
        cardType: 'MasterCard',
        expiryMonth: 12,
        expiryYear: 2030,
      },
      cancellation: null,
      periodEnd: null,
      raw: paid,
    });
  });

  it('способ не сохранён — без него; отмена — с причиной; ожидание — pending', async () => {
    const payment = await client.createPayment(BODY, 'key-remote-2');
    expect(toRemotePayment(payment)).toMatchObject({ status: 'pending', paidAt: null });
    const paid = fake.succeed(payment.id, { saved: false });
    expect(toRemotePayment(paid).savedPaymentMethod).toBeNull();
    const other = await client.createPayment(BODY, 'key-remote-3');
    expect(toRemotePayment(fake.cancel(other.id))).toMatchObject({
      status: 'canceled',
      cancellation: { party: 'yoo_money', reason: 'expired_on_confirmation' },
    });
  });
});

describe('PaymentProvider (§4.1)', () => {
  it('первая оплата: redirect, сохранение способа, metadata и чек; автосписание — по способу', async () => {
    const provider = yookassaProvider({ client, receipt: DEFAULT_RECEIPT_SETTINGS });
    const created = await provider.createPayment({
      amount: { amount: 49_900, currency: 'RUB' },
      idempotenceKey: 'provider-initial',
      description: 'Подписка Корзина',
      metadata: { paymentRowId: 'row-1', subscriptionId: null, kind: 'initial', periodNo: 1 },
      savePaymentMethod: true,
      receiptEmail: 'buyer@example.com',
      returnUrl: 'https://t.me/tema_bot',
    });
    expect(created.confirmationUrl).toContain('yoomoney.ru');
    expect(created.payment).toMatchObject({ status: 'pending', paymentRowId: 'row-1' });
    const sent = fake.requests.at(-1)?.body as Record<string, unknown>;
    expect(sent).toMatchObject({
      amount: { value: '499.00', currency: 'RUB' },
      capture: true,
      save_payment_method: true,
      payment_method_data: { type: 'bank_card' },
      confirmation: { type: 'redirect', return_url: 'https://t.me/tema_bot' },
      metadata: { payment_row_id: 'row-1', kind: 'initial', period_no: '1' },
      receipt: {
        customer: { email: 'buyer@example.com' },
        items: [
          {
            description: 'Подписка Корзина',
            quantity: '1.00',
            amount: { value: '499.00', currency: 'RUB' },
            vat_code: 1,
            payment_subject: 'service',
            payment_mode: 'full_payment',
          },
        ],
      },
    });

    fake.setAutopayOutcome({ reason: 'insufficient_funds' });
    const renewal = await provider.createPayment({
      amount: { amount: 49_900, currency: 'RUB' },
      idempotenceKey: 'provider-renew',
      description: 'Подписка Корзина',
      metadata: { paymentRowId: 'row-2', subscriptionId: 'sub-1', kind: 'renewal', periodNo: 2 },
      savePaymentMethod: false,
      paymentMethodId: 'pm-1',
    });
    expect(renewal.confirmationUrl).toBeNull();
    expect(renewal.payment).toMatchObject({
      status: 'canceled',
      cancellation: { reason: 'insufficient_funds' },
    });
    const autopayBody = fake.requests.at(-1)?.body as Record<string, unknown>;
    expect(autopayBody.payment_method_id).toBe('pm-1');
    expect(autopayBody).not.toHaveProperty('payment_method_data');
    expect(autopayBody).not.toHaveProperty('confirmation');
    fake.setAutopayOutcome('succeeded');
  });
});

describe('чек и вебхуки', () => {
  it('позиция чека — не длиннее 128 символов', () => {
    const receipt = buildReceipt(
      { email: 'a@b.ru', description: 'я'.repeat(200), amountKopecks: 100 },
      DEFAULT_RECEIPT_SETTINGS,
    );
    expect(receipt.items[0]?.description).toHaveLength(128);
  });

  it('IP ЮKassa: подсети и адреса из документации, IPv6 и IPv4 в IPv6-записи', () => {
    for (const ip of [
      '185.71.76.5',
      '185.71.77.31',
      '77.75.153.100',
      '77.75.156.11',
      '77.75.154.200',
      '2a02:5180::1',
      '::ffff:185.71.76.1',
    ]) {
      expect(isYooKassaIp(ip), ip).toBe(true);
    }
    for (const ip of [
      '185.71.76.32',
      '77.75.156.12',
      '127.0.0.1',
      '2a02:5181::1',
      'nonsense',
      '',
    ]) {
      expect(isYooKassaIp(ip), ip).toBe(false);
    }
    expect(createIpAllowlist(['10.0.0.0/8'])('10.1.2.3')).toBe(true);
  });

  it('уведомление: тип, событие и id объекта', () => {
    expect(
      parseNotification({
        type: 'notification',
        event: 'payment.succeeded',
        object: { id: 'p1', status: 'succeeded' },
      }),
    ).toMatchObject({ event: 'payment.succeeded', object: { id: 'p1' } });
    expect(parseNotification({ type: 'notification', event: 'payment.succeeded' })).toBeNull();
    expect(parseNotification('x')).toBeNull();
  });
});

describe('настройки из окружения', () => {
  it('без магазина — null; с магазином — нужны ключ и адрес возврата; ключ не попадает в ошибку', async () => {
    const { yookassaConfigFromEnv } = await import('../src/config.ts');
    expect(yookassaConfigFromEnv({})).toBeNull();
    expect(yookassaConfigFromEnv({ YOOKASSA_SHOP_ID: '' })).toBeNull();
    expect(
      yookassaConfigFromEnv({
        YOOKASSA_SHOP_ID: '123456',
        YOOKASSA_SECRET_KEY: 'test_abc',
        YOOKASSA_RETURN_URL: 'https://t.me/tema_bot',
      }),
    ).toEqual({
      shopId: '123456',
      secretKey: 'test_abc',
      apiUrl: 'https://api.yookassa.ru/v3',
      returnUrl: 'https://t.me/tema_bot',
      receipt: { vatCode: 1, paymentSubject: 'service', paymentMode: 'full_payment' },
    });
    expect(() => yookassaConfigFromEnv({ YOOKASSA_SHOP_ID: '123456' })).toThrow(
      'YOOKASSA_SECRET_KEY, YOOKASSA_RETURN_URL',
    );
    const error = (() => {
      try {
        yookassaConfigFromEnv({
          YOOKASSA_SHOP_ID: '1',
          YOOKASSA_SECRET_KEY: 'секрет-без-префикса',
        });
      } catch (err) {
        return err as Error;
      }
      return null;
    })();
    expect(error?.message).not.toContain('секрет-без-префикса');
  });
});
