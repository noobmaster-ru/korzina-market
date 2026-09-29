import { describe, expect, it } from 'vitest';
import {
  addDays,
  type BillingSubscription,
  billingStatus,
  decideSucceededPayment,
  hasRenewingSubscription,
  PaymentDataError,
  type PaymentDecisionInput,
  periodEndAfterRefund,
  type SubscriptionFacts,
  type SucceededPayment,
} from '../src/index.ts';

// Правила подписки и оплаты (PLAN §8.1, §8.3 п. 5, 8, 9; §8.4; §7.2 «Техника»).

const at = (iso: string) => new Date(iso);
const NOW = at('2026-09-29T12:00:00Z');

function subscription(values: Partial<SubscriptionFacts> = {}): SubscriptionFacts {
  return {
    id: 'sub-1',
    provider: 'yookassa',
    status: 'active',
    autoRenew: true,
    currentPeriodEnd: at('2026-10-20T12:00:00Z'),
    graceUntil: null,
    periodDays: 30,
    ...values,
  };
}

function payment(values: Partial<SucceededPayment> = {}): SucceededPayment {
  return {
    provider: 'yookassa',
    kind: 'initial',
    subscriptionId: null,
    chainAlreadyPaid: false,
    canAutoRenew: true,
    providerPeriodEnd: null,
    ...values,
  };
}

function decide(values: Partial<PaymentDecisionInput> = {}) {
  return decideSucceededPayment({
    payment: payment(),
    subscriptions: [],
    planPeriodDays: 30,
    duplicatePolicy: 'refund',
    now: NOW,
    ...values,
  });
}

describe('decideSucceededPayment: первая оплата', () => {
  it('без подписок — новая с автопродлением, период 30 дней с сейчас (в триале — тоже, остаток сгорает)', () => {
    expect(decide()).toEqual({
      type: 'create',
      autoRenew: true,
      periodStart: NOW,
      periodEnd: at('2026-10-29T12:00:00Z'),
      cancelAtProvider: false,
    });
  });

  it('карта не сохранилась — подписка без автопродления', () => {
    expect(decide({ payment: payment({ canAutoRenew: false }) })).toMatchObject({
      type: 'create',
      autoRenew: false,
    });
  });

  it('ЮKassa при подписке с автопродлением — дубль (§8.3 п. 8); политика extend — +период без автопродления', () => {
    const renewing = subscription({ provider: 'stars', id: 'stars-1' });
    expect(decide({ subscriptions: [renewing] })).toEqual({ type: 'duplicate' });
    expect(decide({ subscriptions: [renewing], duplicatePolicy: 'extend' })).toEqual({
      type: 'create',
      autoRenew: false,
      periodStart: renewing.currentPeriodEnd,
      periodEnd: addDays(renewing.currentPeriodEnd, 30),
      cancelAtProvider: false,
    });
  });

  it('второй оплаченный платёж цепочки «Обновить ссылку» — дубль, даже без подписки', () => {
    expect(decide({ payment: payment({ chainAlreadyPaid: true }) })).toEqual({ type: 'duplicate' });
  });

  it('Stars при подписке ЮKassa с автопродлением — конфликт: +период без автопродления, отменить у Telegram (§8.1)', () => {
    const decision = decide({
      payment: payment({ provider: 'stars', providerPeriodEnd: at('2026-10-29T12:00:00Z') }),
      subscriptions: [subscription()],
    });
    expect(decision).toEqual({
      type: 'create',
      autoRenew: false,
      periodStart: at('2026-10-20T12:00:00Z'),
      periodEnd: at('2026-11-19T12:00:00Z'),
      cancelAtProvider: true,
    });
  });

  it('ЮKassa после «Отменить подписку» — повторное оформление: та же подписка, период с конца текущего (§19 п. 44)', () => {
    const canceled = subscription({ autoRenew: false });
    expect(decide({ subscriptions: [canceled] })).toEqual({
      type: 'extend',
      subscriptionId: 'sub-1',
      autoRenew: true,
      periodStart: canceled.currentPeriodEnd,
      periodEnd: at('2026-11-19T12:00:00Z'),
    });
  });

  it('ЮKassa при отменённой подписке Stars — новая подписка с конца периода Stars', () => {
    const stars = subscription({ provider: 'stars', autoRenew: false });
    expect(decide({ subscriptions: [stars] })).toEqual({
      type: 'create',
      autoRenew: true,
      periodStart: stars.currentPeriodEnd,
      periodEnd: at('2026-11-19T12:00:00Z'),
      cancelAtProvider: false,
    });
  });

  it('Stars — даты Telegram; кривой конец от Telegram не ломает период', () => {
    const end = at('2026-10-29T12:00:05Z');
    expect(decide({ payment: payment({ provider: 'stars', providerPeriodEnd: end }) })).toEqual({
      type: 'create',
      autoRenew: true,
      periodStart: NOW,
      periodEnd: end,
      cancelAtProvider: false,
    });
    expect(
      decide({ payment: payment({ provider: 'stars', providerPeriodEnd: NOW }) }),
    ).toMatchObject({ periodEnd: at('2026-10-29T12:00:00Z') });
  });

  it('истёкшие и отжившие подписки не мешают и не продлеваются', () => {
    const lapsed = subscription({
      autoRenew: false,
      currentPeriodEnd: at('2026-09-01T00:00:00Z'),
    });
    const expired = subscription({ id: 'sub-0', status: 'expired', autoRenew: false });
    expect(decide({ subscriptions: [lapsed, expired] })).toMatchObject({
      type: 'create',
      periodStart: NOW,
    });
  });
});

describe('decideSucceededPayment: продление и ручная оплата', () => {
  it('продление — следующий период с конца текущего', () => {
    const current = subscription({ currentPeriodEnd: at('2026-09-29T11:55:00Z') });
    expect(
      decide({
        payment: payment({ kind: 'renewal', subscriptionId: 'sub-1' }),
        subscriptions: [current],
      }),
    ).toEqual({
      type: 'extend',
      subscriptionId: 'sub-1',
      autoRenew: true,
      // Списали через 5 минут после конца периода (запас на продление): новый — ровно с конца,
      // график не сползает.
      periodStart: at('2026-09-29T11:55:00Z'),
      periodEnd: at('2026-10-29T11:55:00Z'),
    });
    // После past_due — с момента оплаты.
    const pastDue = subscription({
      status: 'past_due',
      currentPeriodEnd: at('2026-09-26T12:00:00Z'),
      graceUntil: at('2026-10-02T12:00:00Z'),
    });
    expect(
      decide({
        payment: payment({ kind: 'renewal', subscriptionId: 'sub-1' }),
        subscriptions: [pastDue],
      }),
    ).toMatchObject({ periodStart: NOW, periodEnd: at('2026-10-29T12:00:00Z') });
    const early = subscription();
    expect(
      decide({
        payment: payment({ kind: 'renewal', subscriptionId: 'sub-1' }),
        subscriptions: [early],
      }),
    ).toMatchObject({ periodStart: early.currentPeriodEnd, periodEnd: at('2026-11-19T12:00:00Z') });
  });

  it('продление Stars — конец по Telegram; автопродление выключили во время списания — остаётся выключенным', () => {
    const stars = subscription({ provider: 'stars', autoRenew: false });
    expect(
      decide({
        payment: payment({
          provider: 'stars',
          kind: 'renewal',
          subscriptionId: 'sub-1',
          providerPeriodEnd: at('2026-11-19T12:00:00Z'),
        }),
        subscriptions: [stars],
      }),
    ).toEqual({
      type: 'extend',
      subscriptionId: 'sub-1',
      autoRenew: false,
      periodStart: stars.currentPeriodEnd,
      periodEnd: at('2026-11-19T12:00:00Z'),
    });
  });

  it('оплата истёкшей подписки её оживляет; при другой подписке с автопродлением — без автопродления', () => {
    const expired = subscription({
      status: 'expired',
      autoRenew: false,
      currentPeriodEnd: at('2026-09-20T00:00:00Z'),
    });
    const input = {
      payment: payment({ kind: 'renewal' as const, subscriptionId: 'sub-1' }),
      subscriptions: [expired],
    };
    expect(decide(input)).toMatchObject({ type: 'extend', autoRenew: true, periodStart: NOW });
    const other = subscription({ id: 'sub-2', provider: 'stars' });
    expect(decide({ ...input, subscriptions: [expired, other] })).toMatchObject({
      type: 'extend',
      autoRenew: false,
    });
  });

  it('ручная оплата включает автопродление, если способ сохранён', () => {
    const pastDue = subscription({
      status: 'past_due',
      autoRenew: false,
      graceUntil: at('2026-10-01T00:00:00Z'),
      currentPeriodEnd: at('2026-09-26T00:00:00Z'),
    });
    expect(
      decide({
        payment: payment({ kind: 'manual', subscriptionId: 'sub-1' }),
        subscriptions: [pastDue],
      }),
    ).toMatchObject({ type: 'extend', autoRenew: true, periodStart: NOW });
  });

  it('ошибки данных: нет подписки, чужой провайдер', () => {
    expect(() => decide({ payment: payment({ kind: 'renewal', subscriptionId: 'nope' }) })).toThrow(
      PaymentDataError,
    );
    expect(() =>
      decide({
        payment: payment({ provider: 'stars', kind: 'renewal', subscriptionId: 'sub-1' }),
        subscriptions: [subscription()],
      }),
    ).toThrow(PaymentDataError);
  });
});

describe('periodEndAfterRefund (§8.3 п. 9)', () => {
  it('последний период — откат к его началу; более ранний — период короче на его длину', () => {
    const start = at('2026-10-20T12:00:00Z');
    const end = at('2026-11-19T12:00:00Z');
    expect(periodEndAfterRefund(end, start, end)).toEqual(start);
    expect(
      periodEndAfterRefund(end, at('2026-09-20T12:00:00Z'), at('2026-10-20T12:00:00Z')),
    ).toEqual(at('2026-10-20T12:00:00Z'));
  });
});

describe('billingStatus: одна функция для B2 и «Настроек» (§7.2)', () => {
  function billing(values: Partial<BillingSubscription> = {}): BillingSubscription {
    return {
      ...subscription(),
      nextChargeAt: at('2026-10-20T12:00:00Z'),
      priceAmount: 49900,
      priceCurrency: 'RUB',
      ...values,
    };
  }

  it('оплачено, автопродление включено [9305, 9291]', () => {
    const main = billing();
    expect(billingStatus({ trialEndsAt: null, subscriptions: [main] }, NOW)).toEqual({
      state: 'paid',
      until: main.currentPeriodEnd,
      daysLeft: 21,
      autoRenew: true,
      nextChargeAt: main.nextChargeAt,
      nextChargeAmount: { amount: 49900, currency: 'RUB' },
      subscription: main,
    });
  });

  it('оплачено, автопродление выключено: списаний нет', () => {
    const main = billing({ autoRenew: false, nextChargeAt: null });
    expect(billingStatus({ trialEndsAt: null, subscriptions: [main] }, NOW)).toMatchObject({
      state: 'paid',
      autoRenew: false,
      nextChargeAt: null,
      nextChargeAmount: null,
      subscription: main,
    });
  });

  it('Stars: следующее списание — конец периода, сумма в звёздах', () => {
    const stars = billing({
      provider: 'stars',
      nextChargeAt: null,
      priceAmount: 299,
      priceCurrency: 'XTR',
    });
    expect(billingStatus({ trialEndsAt: null, subscriptions: [stars] }, NOW)).toMatchObject({
      nextChargeAt: stars.currentPeriodEnd,
      nextChargeAmount: { amount: 299, currency: 'XTR' },
    });
  });

  it('запас на продление: доступ есть, «Осталось» — 0, дата — конец периода', () => {
    const due = billing({
      currentPeriodEnd: at('2026-09-29T11:00:00Z'),
      nextChargeAt: at('2026-09-29T11:00:00Z'),
    });
    expect(billingStatus({ trialEndsAt: null, subscriptions: [due] }, NOW)).toMatchObject({
      state: 'paid',
      until: due.currentPeriodEnd,
      daysLeft: 0,
      autoRenew: true,
    });
  });

  it('past_due: до конца grace, следующее списание — следующая попытка', () => {
    const pastDue = billing({
      status: 'past_due',
      currentPeriodEnd: at('2026-09-28T12:00:00Z'),
      graceUntil: at('2026-10-03T12:00:00Z'),
      nextChargeAt: at('2026-09-30T12:00:00Z'),
    });
    expect(billingStatus({ trialEndsAt: null, subscriptions: [pastDue] }, NOW)).toMatchObject({
      state: 'past_due',
      until: at('2026-10-03T12:00:00Z'),
      daysLeft: 4,
      autoRenew: true,
      nextChargeAt: at('2026-09-30T12:00:00Z'),
    });
  });

  it('триал и нет доступа — без подписки и списаний', () => {
    expect(
      billingStatus({ trialEndsAt: at('2026-10-10T12:00:00Z'), subscriptions: [] }, NOW),
    ).toEqual({
      state: 'trial',
      until: at('2026-10-10T12:00:00Z'),
      daysLeft: 11,
      autoRenew: false,
      nextChargeAt: null,
      nextChargeAmount: null,
      subscription: null,
    });
    expect(billingStatus({ trialEndsAt: null, subscriptions: [] }, NOW)).toMatchObject({
      state: 'inactive',
      until: null,
      daysLeft: 0,
      subscription: null,
    });
  });

  it('несколько подписок: основная — с автопродлением', () => {
    const extra = billing({
      id: 'extra',
      autoRenew: false,
      nextChargeAt: null,
      currentPeriodEnd: at('2026-12-01T00:00:00Z'),
    });
    const main = billing();
    const status = billingStatus({ trialEndsAt: null, subscriptions: [extra, main] }, NOW);
    expect(status.subscription?.id).toBe('sub-1');
    expect(status.until).toEqual(at('2026-12-01T00:00:00Z'));
  });
});

describe('hasRenewingSubscription (§7.2: кнопка оплаты при автопродлении → B2)', () => {
  it('живая с автопродлением — да; без автопродления, истёкшая, отжившая — нет', () => {
    expect(hasRenewingSubscription([subscription()], NOW)).toBe(true);
    expect(hasRenewingSubscription([subscription({ autoRenew: false })], NOW)).toBe(false);
    expect(
      hasRenewingSubscription([subscription({ status: 'expired', autoRenew: false })], NOW),
    ).toBe(false);
    // Запас на продление кончился, подписку ещё не перевели в expired.
    expect(
      hasRenewingSubscription(
        [subscription({ currentPeriodEnd: at('2026-09-27T00:00:00Z') })],
        NOW,
      ),
    ).toBe(false);
    expect(hasRenewingSubscription([], NOW)).toBe(false);
  });
});
