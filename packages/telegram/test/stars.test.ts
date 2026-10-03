import { Api, GrammyError } from 'grammy';
import { describe, expect, it } from 'vitest';
import {
  createStarsInvoiceLink,
  parseStarsPayload,
  STARS_INVOICE_DESCRIPTION,
  STARS_SUBSCRIPTION_PERIOD_S,
  StarsRejectedError,
  starsPayload,
  starsProvider,
} from '../src/stars.ts';

// Telegram Stars (PLAN §8.4; этап 5.4): счёт-подписка, payload, возврат и отмена продления.
// Bot API без сети — трансформер grammY отвечает сам и записывает вызовы.

const TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
const USER_ID = '0192f000-0000-7000-8000-000000000042';

interface Call {
  readonly method: string;
  readonly payload: Record<string, unknown>;
}

function fakeApi(responder: (call: Call) => unknown = () => true) {
  const calls: Call[] = [];
  const api = new Api(TOKEN);
  api.config.use(async (_prev, method, payload) => {
    const call = { method, payload: payload as Record<string, unknown> };
    calls.push(call);
    const result = responder(call);
    if (typeof result === 'object' && result !== null && 'error' in result) {
      return { ok: false, ...(result as { error: object }).error } as never;
    }
    return { ok: true, result } as never;
  });
  return { api, calls };
}

const error = (code: number, description: string) => ({
  error: { error_code: code, description },
});

describe('payload счёта', () => {
  it('`sub:<users.id>:<нонс>` — разбирается обратно; чужой формат — null', () => {
    const payload = starsPayload(USER_ID);
    expect(payload).toMatch(/^sub:0192f000-0000-7000-8000-000000000042:[0-9a-f]{16}$/);
    // До 128 байт у Telegram.
    expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(128);
    expect(parseStarsPayload(payload)).toEqual({ userId: USER_ID });
    expect(starsPayload(USER_ID)).not.toBe(payload);
    expect(parseStarsPayload('sub:not-a-uuid:0123456789abcdef')).toBeNull();
    expect(parseStarsPayload(`${payload}x`)).toBeNull();
    expect(parseStarsPayload('')).toBeNull();
  });
});

describe('createStarsInvoiceLink (§8.4 п. 1)', () => {
  it('подписка на 30 дней в XTR, provider_token пустой, одна позиция — цена тарифа', async () => {
    const { api, calls } = fakeApi(() => 'https://t.me/$invoice');
    const invoice = await createStarsInvoiceLink(api, USER_ID, {
      title: 'Подписка Корзина',
      description: STARS_INVOICE_DESCRIPTION,
      label: 'Подписка Корзина',
      priceXtr: 299,
    });
    expect(invoice.url).toBe('https://t.me/$invoice');
    expect(parseStarsPayload(invoice.payload)).toEqual({ userId: USER_ID });
    expect(calls).toEqual([
      {
        method: 'createInvoiceLink',
        payload: {
          title: 'Подписка Корзина',
          description: STARS_INVOICE_DESCRIPTION,
          payload: invoice.payload,
          provider_token: '',
          currency: 'XTR',
          prices: [{ label: 'Подписка Корзина', amount: 299 }],
          subscription_period: STARS_SUBSCRIPTION_PERIOD_S,
        },
      },
    ]);
    expect(STARS_SUBSCRIPTION_PERIOD_S).toBe(2_592_000);
  });

  it('название и описание — в пределах Bot API (32 и 255 символов)', async () => {
    const { api, calls } = fakeApi(() => 'https://t.me/$invoice');
    await createStarsInvoiceLink(api, USER_ID, {
      title: 'Т'.repeat(40),
      description: 'О'.repeat(300),
      label: 'Подписка',
      priceXtr: 1,
    });
    expect(String(calls[0]?.payload.title)).toHaveLength(32);
    expect(String(calls[0]?.payload.description)).toHaveLength(255);
    expect(STARS_INVOICE_DESCRIPTION.length).toBeLessThanOrEqual(255);
  });
});

describe('starsProvider (§8.4 п. 5)', () => {
  it('возврат — refundStarPayment по id оплаты; уже возвращён — тоже успех', async () => {
    const { api, calls } = fakeApi();
    const provider = starsProvider(api);
    const input = {
      providerPaymentId: 'stxCharge',
      amount: { amount: 299, currency: 'XTR' as const },
      idempotenceKey: 'refund-1',
      payerExternalId: 42,
    };
    expect(await provider.refund(input)).toEqual({
      providerRefundId: 'stxCharge',
      status: 'succeeded',
    });
    expect(calls).toEqual([
      {
        method: 'refundStarPayment',
        payload: { user_id: 42, telegram_payment_charge_id: 'stxCharge' },
      },
    ]);
    const again = starsProvider(
      fakeApi(() => error(400, 'Bad Request: CHARGE_ALREADY_REFUNDED')).api,
    );
    expect(await again.refund(input)).toMatchObject({ status: 'succeeded' });
  });

  it('отказ Bot API (4xx) — StarsRejectedError; 5xx — ошибка как есть (повтор задачи)', async () => {
    const input = {
      providerPaymentId: 'stxCharge',
      amount: { amount: 299, currency: 'XTR' as const },
      idempotenceKey: 'refund-1',
      payerExternalId: 42,
    };
    const rejected = starsProvider(fakeApi(() => error(400, 'Bad Request: CHARGE_NOT_FOUND')).api);
    await expect(rejected.refund(input)).rejects.toMatchObject({
      name: 'StarsRejectedError',
      method: 'refundStarPayment',
      code: 'Bad Request: CHARGE_NOT_FOUND',
    });
    const down = starsProvider(fakeApi(() => error(502, 'Bad Gateway')).api);
    const failure = await down.refund(input).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(GrammyError);
    expect(failure).not.toBeInstanceOf(StarsRejectedError);
    await expect(rejected.refund({ ...input, payerExternalId: undefined })).rejects.toThrow(
      'нужен id пользователя',
    );
  });

  it('отмена продления — editUserStarSubscription(is_canceled=true); отказ — StarsRejectedError', async () => {
    const { api, calls } = fakeApi();
    await starsProvider(api).cancelAutoRenew({ providerRef: 'stxFirst', payerExternalId: 42 });
    expect(calls).toEqual([
      {
        method: 'editUserStarSubscription',
        payload: { user_id: 42, telegram_payment_charge_id: 'stxFirst', is_canceled: true },
      },
    ]);
    const rejected = starsProvider(
      fakeApi(() => error(400, 'Bad Request: SUBSCRIPTION_NOT_ACTIVE')).api,
    );
    await expect(
      rejected.cancelAutoRenew({ providerRef: 'stxFirst', payerExternalId: 42 }),
    ).rejects.toBeInstanceOf(StarsRejectedError);
  });

  it('создать платёж или спросить его статус у Stars нельзя — оплату присылает Telegram', async () => {
    const provider = starsProvider(fakeApi().api);
    expect(provider.id).toBe('stars');
    await expect(provider.getPayment('stx')).rejects.toThrow('оплату присылает Telegram');
  });
});
