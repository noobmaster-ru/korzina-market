// Подписка и оплата (PLAN §8.1, §8.3, §8.4): чистые правила. Транзакцию, блокировки и запись
// ведёт вызывающий код — `applyPayment` в apps/worker; здесь только «что сделать» по фактам.
import {
  type AccessState,
  resolveAccess,
  type SubscriptionAccessSource,
  subscriptionLapsed,
  subscriptionPaidUntil,
} from './access.ts';

const DAY_MS = 86_400_000;

/** Провайдер оплаты (§8.3, §8.4). Совпадает с `PaymentProvider` @tema/db. */
export type BillingProvider = 'yookassa' | 'stars';

/** Вид платежа (§9, `metadata.kind`). */
export type PaymentKind = 'initial' | 'renewal' | 'manual';

/** Дубль оплаты (§8.3 п. 8, §19 п. 9): возврат (по умолчанию) или +период без автопродления. */
export type DuplicatePolicy = 'refund' | 'extend';

/** Подписка пользователя — вход правил оплаты и статуса. */
export interface SubscriptionFacts extends SubscriptionAccessSource {
  readonly id: string;
  readonly provider: BillingProvider;
  /** Длина периода, зафиксированная при оформлении (`subscriptions.period_days`). */
  readonly periodDays: number;
}

/** Конец периода длиной `days` суток от `start`. */
export function addDays(start: Date, days: number): Date {
  return new Date(start.getTime() + days * DAY_MS);
}

function later(a: Date, b: Date): Date {
  return b.getTime() > a.getTime() ? b : a;
}

/** Конец периода по провайдеру (Stars), если он после начала; иначе — начало + период. */
function periodEnd(start: Date, providerEnd: Date | null, days: number): Date {
  return providerEnd !== null && providerEnd.getTime() > start.getTime()
    ? providerEnd
    : addDays(start, days);
}

/**
 * Есть живая подписка с автопродлением: новая первая оплата была бы дублем (§8.3 п. 8), поэтому
 * кнопки оплаты вместо ссылки отвечают статусом (§7.2: «Любая кнопка оплаты… → B2»).
 */
export function hasRenewingSubscription(
  subscriptions: readonly SubscriptionAccessSource[],
  now: Date,
): boolean {
  return subscriptions.some(
    (subscription) =>
      subscription.autoRenew &&
      subscription.status !== 'expired' &&
      !subscriptionLapsed(subscription, now),
  );
}

// ─── Успешный платёж (§8.3 п. 5, п. 8; §8.1 «Конфликт провайдеров») ─────────

export interface SucceededPayment {
  readonly provider: BillingProvider;
  readonly kind: PaymentKind;
  /** Подписка из `metadata.subscription_id` (продление, ручная оплата); у первой оплаты — null. */
  readonly subscriptionId: string | null;
  /** В цепочке «🔁 Обновить ссылку» (`superseded_by`) уже есть оплаченный платёж (§8.3 п. 8). */
  readonly chainAlreadyPaid: boolean;
  /**
   * Можно ли продлевать автоматически: ЮKassa — способ оплаты сохранён
   * (`payment_method.saved`), Stars — всегда (подписку ведёт Telegram).
   */
  readonly canAutoRenew: boolean;
  /** Stars: конец периода по Telegram (`subscription_expiration_date`); ЮKassa — null. */
  readonly providerPeriodEnd: Date | null;
}

export interface PaymentDecisionInput {
  readonly payment: SucceededPayment;
  /** Подписки пользователя: живые (`active`/`past_due`) и та, на которую ссылается платёж. */
  readonly subscriptions: readonly SubscriptionFacts[];
  /** Длина периода действующего тарифа — для новой подписки (§8.1: 30 дней). */
  readonly planPeriodDays: number;
  readonly duplicatePolicy: DuplicatePolicy;
  readonly now: Date;
}

export type PaymentDecision =
  /** Дубль (§8.3 п. 8): период не продлевается, деньги возвращаются. */
  | { readonly type: 'duplicate' }
  /** Новая подписка. `cancelAtProvider` — лишняя подписка Stars: отменить у Telegram (§8.1). */
  | {
      readonly type: 'create';
      readonly autoRenew: boolean;
      readonly periodStart: Date;
      readonly periodEnd: Date;
      readonly cancelAtProvider: boolean;
    }
  /** Оплачен следующий период существующей подписки (продление или повторное оформление). */
  | {
      readonly type: 'extend';
      readonly subscriptionId: string;
      readonly autoRenew: boolean;
      readonly periodStart: Date;
      readonly periodEnd: Date;
    };

/** Нарушение данных: платёж ссылается не на ту подписку. Бизнес-исходом не считается. */
export class PaymentDataError extends Error {
  override readonly name = 'PaymentDataError';
}

/**
 * Что сделать с успешным платежом (§8.3 п. 5). Правила:
 * - второй оплаченный платёж цепочки «Обновить ссылку» — дубль (§8.3 п. 8);
 * - продление и ручная оплата — следующий период своей подписки: `max(now, конец) + период`,
 *   своевременное продление активной — ровно с конца
 *   (у Stars конец — по Telegram); истёкшая подписка оживает;
 * - первая оплата при подписке с автопродлением: ЮKassa — дубль (§8.3 п. 8), Stars — конфликт
 *   провайдеров: +период без автопродления, лишнюю подписку Stars отменить (§8.1);
 * - первая оплата ЮKassa при её же подписке без автопродления — повторное оформление: период
 *   с конца текущего, автопродление снова включается (§8.3 п. 8, §19 п. 44);
 * - иначе новая подписка: ЮKassa — с конца самой поздней живой подписки или сейчас, Stars —
 *   по датам Telegram. Остаток триала сгорает (§8.1).
 * Дубль при `duplicate_policy = extend` — +период без автопродления вместо возврата.
 */
export function decideSucceededPayment(input: PaymentDecisionInput): PaymentDecision {
  const { payment, now } = input;
  const live = input.subscriptions.filter(
    (subscription) => subscription.status !== 'expired' && !subscriptionLapsed(subscription, now),
  );
  const latestLiveEnd = live.reduce<Date | null>(
    (end, subscription) =>
      end === null ? subscription.currentPeriodEnd : later(end, subscription.currentPeriodEnd),
    null,
  );
  const fromLatest = latestLiveEnd === null ? now : later(now, latestLiveEnd);

  const extraPeriod = (cancelAtProvider: boolean): PaymentDecision => ({
    type: 'create',
    autoRenew: false,
    periodStart: fromLatest,
    periodEnd: addDays(fromLatest, input.planPeriodDays),
    cancelAtProvider,
  });
  const duplicate = (): PaymentDecision =>
    input.duplicatePolicy === 'extend' ? extraPeriod(false) : { type: 'duplicate' };

  if (payment.chainAlreadyPaid) return duplicate();

  if (payment.kind !== 'initial') {
    const target = input.subscriptions.find((s) => s.id === payment.subscriptionId);
    if (target === undefined) {
      throw new PaymentDataError(`платёж ${payment.kind} без своей подписки`);
    }
    if (target.provider !== payment.provider) {
      throw new PaymentDataError(`платёж ${payment.provider} за подписку ${target.provider}`);
    }
    const otherRenewing = live.some((s) => s.autoRenew && s.id !== target.id);
    const wantsRenew = payment.kind === 'manual' || target.autoRenew || target.status === 'expired';
    // Своевременное продление активной подписки — ровно с конца периода: доступ держал запас на
    // продление, и график списаний не сползает на время ожидания `charge_due`. После `past_due`
    // или истечения — с момента оплаты (§8.3 п. 5: `max(now, end)`).
    const start =
      payment.kind === 'renewal' && target.status === 'active'
        ? target.currentPeriodEnd
        : later(now, target.currentPeriodEnd);
    return {
      type: 'extend',
      subscriptionId: target.id,
      autoRenew: wantsRenew && payment.canAutoRenew && !otherRenewing,
      periodStart: start,
      periodEnd: periodEnd(start, payment.providerPeriodEnd, target.periodDays),
    };
  }

  const renewing = live.find((subscription) => subscription.autoRenew);
  if (renewing !== undefined) {
    return payment.provider === 'stars' ? extraPeriod(true) : duplicate();
  }

  if (payment.provider === 'yookassa') {
    const sameProvider = live
      .filter((subscription) => subscription.provider === 'yookassa')
      .sort((a, b) => b.currentPeriodEnd.getTime() - a.currentPeriodEnd.getTime())[0];
    if (sameProvider !== undefined) {
      const start = later(now, sameProvider.currentPeriodEnd);
      return {
        type: 'extend',
        subscriptionId: sameProvider.id,
        autoRenew: payment.canAutoRenew,
        periodStart: start,
        periodEnd: addDays(start, sameProvider.periodDays),
      };
    }
    return {
      type: 'create',
      autoRenew: payment.canAutoRenew,
      periodStart: fromLatest,
      periodEnd: addDays(fromLatest, input.planPeriodDays),
      cancelAtProvider: false,
    };
  }

  return {
    type: 'create',
    autoRenew: payment.canAutoRenew,
    periodStart: now,
    periodEnd: periodEnd(now, payment.providerPeriodEnd, input.planPeriodDays),
    cancelAtProvider: false,
  };
}

// ─── Возврат (§8.3 п. 9) ─────────────────────────────────────────────────────

/**
 * Конец периода подписки после возврата платежа за период `[paidStart, paidEnd)`: возвращён
 * последний период — откат к его началу, более ранний — период короче на его длину.
 */
export function periodEndAfterRefund(currentEnd: Date, paidStart: Date, paidEnd: Date): Date {
  if (paidEnd.getTime() >= currentEnd.getTime()) return paidStart;
  return new Date(currentEnd.getTime() - (paidEnd.getTime() - paidStart.getTime()));
}

// ─── Статус подписки: B2 и «Настройки» (§7.2 «Техника», §6.2 `/v1/billing`) ───

/** Подписка для строки статуса: что показать о списаниях. */
export interface BillingSubscription extends SubscriptionFacts {
  /** ЮKassa: следующая попытка списания (`subscriptions.next_charge_at`); Stars — null. */
  readonly nextChargeAt: Date | null;
  readonly priceAmount: number;
  readonly priceCurrency: 'RUB' | 'XTR';
}

export interface BillingSources {
  readonly trialEndsAt: Date | null;
  readonly subscriptions: readonly BillingSubscription[];
}

export interface BillingStatus {
  /** `paid` | `trial` | `inactive` | `past_due` → чип (§6.2). */
  readonly state: AccessState;
  /** «Доступ активен до» [9305], «Дней до окончания» в B2 [9291] — без запаса на продление. */
  readonly until: Date | null;
  /** floor, как «Осталось» и «Дней до окончания: 29» (§7.2). */
  readonly daysLeft: number;
  /** «Автопродление — Включено» [9305]. */
  readonly autoRenew: boolean;
  /** «Следующее списание» [9305], «Дата следующего списания» [9291]; без автопродления — null. */
  readonly nextChargeAt: Date | null;
  readonly nextChargeAmount: { readonly amount: number; readonly currency: 'RUB' | 'XTR' } | null;
  /** Подписка, о которой строка статуса: с автопродлением, иначе самая поздняя. */
  readonly subscription: BillingSubscription | null;
}

/**
 * Статус для B2 и экрана «Настройки» — одна функция на оба места (§7.2 «Техника»): одни и те же
 * даты, `days_left` через floor. Даты — по концу оплаченного периода, запас на продление не
 * показывается. Следующее списание: ЮKassa — `next_charge_at` (у `past_due` — следующая
 * попытка), Stars — конец периода (списывает Telegram).
 */
export function billingStatus(sources: BillingSources, now: Date): BillingStatus {
  const access = resolveAccess(sources, now);
  const live = sources.subscriptions.filter(
    (subscription) => subscription.status !== 'expired' && !subscriptionLapsed(subscription, now),
  );
  const main =
    live.find((subscription) => subscription.autoRenew) ??
    [...live].sort(
      (a, b) =>
        (subscriptionPaidUntil(b)?.getTime() ?? 0) - (subscriptionPaidUntil(a)?.getTime() ?? 0),
    )[0] ??
    null;
  const paid = access.state === 'paid' || access.state === 'past_due';
  const autoRenew = paid && main?.autoRenew === true;
  const nextChargeAt =
    !autoRenew || main === null
      ? null
      : main.provider === 'stars'
        ? main.currentPeriodEnd
        : (main.nextChargeAt ?? main.currentPeriodEnd);
  const until = access.until;
  return {
    state: access.state,
    until,
    daysLeft:
      until === null ? 0 : Math.max(0, Math.floor((until.getTime() - now.getTime()) / DAY_MS)),
    autoRenew,
    nextChargeAt,
    nextChargeAmount:
      autoRenew && main !== null
        ? { amount: main.priceAmount, currency: main.priceCurrency }
        : null,
    subscription: paid ? main : null,
  };
}
