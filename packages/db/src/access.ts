import type { Database } from './client.ts';
import type { AccessState, PaymentCurrency, PaymentProvider, SubscriptionStatus } from './enums.ts';

// Источники доступа пользователя (PLAN §8.1, §4 принцип 5): триал и подписки. Один запрос для
// всех, кто считает доступ, — API (bootstrap, paywall, админка), бот (/start) и worker
// (access.recompute, канал, B2). Правила — `resolveAccess` и `billingStatus` в @tema/domain:
// поля ниже совпадают с их входом по форме (пакеты друг от друга не зависят).
//
// Инвариант: подписки пользователя меняются только под блокировкой его строки `users`
// (миграция 20260929150000_billing). Поэтому `lock` блокирует одну строку `users`, а подписки,
// прочитанные после неё в той же транзакции, до конца транзакции не изменятся.

/** Живая подписка (`active` или `past_due`): источник доступа и строки статуса. */
export interface SubscriptionSource {
  readonly id: string;
  readonly provider: PaymentProvider;
  readonly status: Extract<SubscriptionStatus, 'active' | 'past_due'>;
  readonly autoRenew: boolean;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly graceUntil: Date | null;
  readonly nextChargeAt: Date | null;
  readonly priceAmount: number;
  readonly priceCurrency: PaymentCurrency;
  readonly periodDays: number;
}

export interface UserAccessSources {
  /** Запомненное состояние (`users.access_state`) — кэш, который ведёт access.recompute. */
  readonly accessState: AccessState;
  readonly trialStartedAt: Date | null;
  readonly trialEndsAt: Date | null;
  readonly subscriptions: readonly SubscriptionSource[];
}

export interface LoadAccessSourcesOptions {
  /** `SELECT … FOR UPDATE` строки `users`; только внутри транзакции. */
  readonly lock?: boolean;
}

function subscriptionsQuery(db: Database) {
  return db
    .selectFrom('subscriptions')
    .select([
      'id',
      'user_id',
      'provider',
      'status',
      'auto_renew',
      'current_period_start',
      'current_period_end',
      'grace_until',
      'next_charge_at',
      'price_amount',
      'price_currency',
      'period_days',
    ])
    .where('status', 'in', ['active', 'past_due'])
    .orderBy('current_period_end')
    .orderBy('id');
}

type SubscriptionRow = Awaited<
  ReturnType<ReturnType<typeof subscriptionsQuery>['execute']>
>[number];

function toSource(row: SubscriptionRow): SubscriptionSource {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status as SubscriptionSource['status'],
    autoRenew: row.auto_renew,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    graceUntil: row.grace_until,
    nextChargeAt: row.next_charge_at,
    priceAmount: row.price_amount,
    priceCurrency: row.price_currency,
    periodDays: row.period_days,
  };
}

/** Триал и живые подписки пользователя; `undefined` — пользователя нет. */
export async function loadAccessSources(
  db: Database,
  userId: string,
  options: LoadAccessSourcesOptions = {},
): Promise<UserAccessSources | undefined> {
  if (options.lock === true && !db.isTransaction) {
    throw new Error('loadAccessSources: блокировка строки users — только внутри транзакции');
  }
  const user = await db
    .selectFrom('users')
    .select(['access_state', 'trial_started_at', 'trial_ends_at'])
    .where('id', '=', userId)
    .$if(options.lock === true, (qb) => qb.forUpdate())
    .executeTakeFirst();
  if (user === undefined) return undefined;
  const subscriptions = await subscriptionsQuery(db).where('user_id', '=', userId).execute();
  return {
    accessState: user.access_state,
    trialStartedAt: user.trial_started_at,
    trialEndsAt: user.trial_ends_at,
    subscriptions: subscriptions.map(toSource),
  };
}

/** Живые подписки нескольких пользователей (список в админке): `users.id` → подписки. */
export async function loadSubscriptionSources(
  db: Database,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, readonly SubscriptionSource[]>> {
  const result = new Map<string, SubscriptionSource[]>();
  if (userIds.length === 0) return result;
  const rows = await subscriptionsQuery(db)
    .where('user_id', 'in', [...userIds])
    .execute();
  for (const row of rows) {
    const list = result.get(row.user_id);
    if (list === undefined) result.set(row.user_id, [toSource(row)]);
    else list.push(toSource(row));
  }
  return result;
}
