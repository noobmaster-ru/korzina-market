// Доступ к каталогу (PLAN §8.1): один источник истины — access_until, его используют API,
// бот и канал (§4, принцип 5). Чистые функции: данные из БД передаёт вызывающий код.

/**
 * Состояние доступа, как `users.access_state` (@tema/db) и `access.state` в bootstrap
 * (@tema/contracts). Значения совпадают намеренно, пакеты друг от друга не зависят.
 * - `paid` — оплаченный период подписки;
 * - `past_due` — идут повторные списания, доступ сохраняется до grace (§8.3, §19 п. 6);
 * - `trial` — триал 30 дней с первого /start [решение 7];
 * - `inactive` — доступа нет (триал не начат или всё закончилось).
 */
export type AccessState = 'inactive' | 'trial' | 'paid' | 'past_due';

/** Статус подписки (§8.1). Отдельного `canceled` нет: это `active` с `auto_renew=false`. */
export type SubscriptionStatus = 'active' | 'past_due' | 'expired';

/**
 * Подписка как источник доступа (`subscriptions`, §9; этап 5.1). Живые подписки читает
 * `loadAccessSources` (@tema/db) — поля совпадают по форме.
 */
export interface SubscriptionAccessSource {
  readonly status: SubscriptionStatus;
  readonly autoRenew: boolean;
  readonly currentPeriodEnd: Date;
  /** Только для `past_due`: доступ до последней попытки списания (§8.3, §19 п. 6). */
  readonly graceUntil: Date | null;
}

/**
 * Запас на продление (решение заказчика 29.09.2026, §8.1): у активной подписки с
 * автопродлением доступ держится после конца периода, пока ждём исход списания — ЮKassa
 * списывает `billing.charge_due` раз в 10 минут, Stars — Telegram, и апдейт приходит не сразу.
 * Без запаса обход `access.recompute` (раз в 5 минут) успевал бы раньше: B4 и удаление из
 * канала каждый месяц, через минуты — новая ссылка. Отказ заканчивает доступ сразу: жёсткий —
 * подписка `expired`, мягкий — `past_due` со своим grace (§19 п. 6), Stars `failed` — `expired`.
 * На экранах и в B2 даты и «Осталось» — по концу периода, без запаса.
 */
export const RENEWAL_GRACE_MS = 24 * 60 * 60 * 1000;

export interface AccessSources {
  /** `users.trial_ends_at`; NULL — триал не начинался (/start не было). */
  readonly trialEndsAt: Date | null;
  /** Подписки пользователя (этап 5). Учитываются `active` и `past_due`. */
  readonly subscriptions?: readonly SubscriptionAccessSource[];
}

export interface Access {
  readonly state: AccessState;
  /**
   * Конец доступа для показа (`accessUntil`); `null`, когда доступа нет (на экране — «Нет
   * активного периода», 9327). В запасе на продление — уже в прошлом, а доступ есть.
   */
  readonly until: Date | null;
  /**
   * Когда доступ закончится на самом деле: как `until`, а у подписки с автопродлением — с запасом
   * на продление. Для проверки по часам (Mini App); `null` — доступа нет.
   */
  readonly endsAt: Date | null;
  readonly hasAccess: boolean;
}

function laterOf(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b;
  if (b === null) return a;
  return b.getTime() > a.getTime() ? b : a;
}

/**
 * Оплаченный конец доступа по подписке — для показа: период, у `past_due` — ещё и grace.
 * `null` — подписка истекла.
 */
export function subscriptionPaidUntil(subscription: SubscriptionAccessSource): Date | null {
  switch (subscription.status) {
    case 'active':
      return subscription.currentPeriodEnd;
    case 'past_due':
      return laterOf(subscription.currentPeriodEnd, subscription.graceUntil);
    case 'expired':
      return null;
  }
}

/**
 * Когда подписка перестаёт давать доступ: оплаченный конец, а у активной с автопродлением —
 * ещё и запас на продление (`RENEWAL_GRACE_MS`).
 */
export function subscriptionAccessEnd(subscription: SubscriptionAccessSource): Date | null {
  const paidUntil = subscriptionPaidUntil(subscription);
  if (paidUntil === null) return null;
  if (subscription.status === 'active' && subscription.autoRenew) {
    return new Date(paidUntil.getTime() + RENEWAL_GRACE_MS);
  }
  return paidUntil;
}

/**
 * Подписка больше не даёт доступа, хотя ещё `active`/`past_due`: период прошёл, запас и grace —
 * тоже. Такую подписку access.recompute переводит в `expired`.
 */
export function subscriptionLapsed(subscription: SubscriptionAccessSource, now: Date): boolean {
  const end = subscriptionAccessEnd(subscription);
  return end === null || end.getTime() <= now.getTime();
}

/**
 * `access_until = max(trial_ends_at, current_period_end (+ grace только для past_due))` (§8.1) —
 * конец доступа для показа и ключ B4 «доступ закончился». `null` — источников доступа нет.
 * Результат может быть в прошлом: доступ закончился или идёт запас на продление.
 */
export function accessUntil(sources: AccessSources): Date | null {
  let until = sources.trialEndsAt;
  for (const subscription of sources.subscriptions ?? []) {
    until = laterOf(until, subscriptionPaidUntil(subscription));
  }
  return until;
}

/**
 * Доступ на момент `now`: по `accessUntil`, а у подписки с автопродлением — с запасом на
 * продление. Подписка важнее триала: если оплата прошла во время триала, период начинается
 * сразу, а остаток триала сгорает (§8.1) — состояние `paid`/`past_due`.
 */
export function resolveAccess(sources: AccessSources, now: Date): Access {
  const nowMs = now.getTime();
  let covering: SubscriptionAccessSource | null = null;
  let coveringEnd = 0;
  for (const subscription of sources.subscriptions ?? []) {
    const end = subscriptionAccessEnd(subscription)?.getTime() ?? 0;
    if (end > nowMs && end > coveringEnd) {
      covering = subscription;
      coveringEnd = end;
    }
  }
  const trialEnd = sources.trialEndsAt?.getTime() ?? 0;
  const endsAtMs = Math.max(coveringEnd, trialEnd);
  if (endsAtMs <= nowMs) return { state: 'inactive', until: null, endsAt: null, hasAccess: false };
  const until = accessUntil(sources);
  const endsAt = new Date(endsAtMs);
  if (covering !== null) {
    const state = covering.status === 'past_due' ? 'past_due' : 'paid';
    return { state, until, endsAt, hasAccess: true };
  }
  return { state: 'trial', until, endsAt, hasAccess: true };
}

/** Удобная форма для проверки paywall (§6.2): есть ли доступ прямо сейчас. */
export function hasAccess(sources: AccessSources, now: Date): boolean {
  return resolveAccess(sources, now).hasAccess;
}

const DAY_MS = 86_400_000;

/**
 * Сколько целых дней доступа осталось: floor, как `days_left` в `/v1/billing` (§6.2)
 * и «Дней до окончания: 29» в B2 [9291]. Нет доступа — 0.
 */
export function daysLeft(until: Date | null, now: Date): number {
  if (until === null) return 0;
  return Math.max(0, Math.floor((until.getTime() - now.getTime()) / DAY_MS));
}

/** Конец триала, который стартует в `startedAt` (§8.1: `trial_ends_at = now() + trial_days`). */
export function trialEndsAt(startedAt: Date, trialDays: number): Date {
  return new Date(startedAt.getTime() + trialDays * DAY_MS);
}
