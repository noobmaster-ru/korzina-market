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
 * Подписка как источник доступа. Появится на этапе 5.1 (`subscriptions`, §9); до этого
 * вызывающий код передаёт пустой список.
 */
export interface SubscriptionAccessSource {
  readonly status: SubscriptionStatus;
  readonly currentPeriodEnd: Date;
  /** Только для `past_due`: доступ до последней попытки списания (§8.3, §19 п. 6). */
  readonly graceUntil: Date | null;
}

export interface AccessSources {
  /** `users.trial_ends_at`; NULL — триал не начинался (/start не было). */
  readonly trialEndsAt: Date | null;
  /** Подписки пользователя (этап 5). Учитываются `active` и `past_due`. */
  readonly subscriptions?: readonly SubscriptionAccessSource[];
}

export interface Access {
  readonly state: AccessState;
  /** Конец доступа; `null`, когда доступа нет (на экране — «Нет активного периода», 9327). */
  readonly until: Date | null;
  readonly hasAccess: boolean;
}

function laterOf(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b;
  if (b === null) return a;
  return b.getTime() > a.getTime() ? b : a;
}

/** Конец доступа по одной подписке: период, а для `past_due` — ещё и grace. */
function subscriptionEnd(subscription: SubscriptionAccessSource): Date | null {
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
 * `access_until = max(trial_ends_at, current_period_end (+ grace только для past_due))` (§8.1).
 * `null` — источников доступа нет. Результат может быть в прошлом: доступ закончился.
 */
export function accessUntil(sources: AccessSources): Date | null {
  let until = sources.trialEndsAt;
  for (const subscription of sources.subscriptions ?? []) {
    until = laterOf(until, subscriptionEnd(subscription));
  }
  return until;
}

/**
 * Доступ на момент `now`. Подписка важнее триала: если оплата прошла во время триала,
 * период начинается сразу, а остаток триала сгорает (§8.1) — состояние `paid`/`past_due`.
 * `until` — общий конец доступа по всем источникам.
 */
export function resolveAccess(sources: AccessSources, now: Date): Access {
  const nowMs = now.getTime();
  const until = accessUntil(sources);
  if (until === null || until.getTime() <= nowMs) {
    return { state: 'inactive', until: null, hasAccess: false };
  }

  let covering: SubscriptionAccessSource | null = null;
  let coveringEnd = 0;
  for (const subscription of sources.subscriptions ?? []) {
    const end = subscriptionEnd(subscription)?.getTime() ?? 0;
    if (end > nowMs && end > coveringEnd) {
      covering = subscription;
      coveringEnd = end;
    }
  }
  if (covering !== null) {
    return { state: covering.status === 'past_due' ? 'past_due' : 'paid', until, hasAccess: true };
  }
  return { state: 'trial', until, hasAccess: true };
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
