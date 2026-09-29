import type { Database, SubscriptionSource } from '@tema/db';
import { RENEWAL_GRACE_MS, subscriptionLapsed } from '@tema/domain';
import { type RawBuilder, sql } from 'kysely';

// Подписки в worker (PLAN §8.1): переход в `expired` и то же правило «подписка ещё даёт доступ»
// на SQL для обхода access.recompute. Правило — `subscriptionAccessEnd` (@tema/domain): период,
// у активной с автопродлением — плюс запас на продление, у `past_due` — grace.

/**
 * Подписки, которые больше не дают доступа (период, запас и grace прошли), — в `expired`.
 * Только под блокировкой строки `users` (инвариант миграции 20260929150000_billing).
 */
export async function expireLapsedSubscriptions(
  trx: Database,
  subscriptions: readonly SubscriptionSource[],
  now: Date,
): Promise<string[]> {
  const lapsed = subscriptions
    .filter((subscription) => subscriptionLapsed(subscription, now))
    .map((subscription) => subscription.id);
  if (lapsed.length === 0) return [];
  await trx
    .updateTable('subscriptions')
    .set({
      status: 'expired',
      auto_renew: false,
      next_charge_at: null,
      grace_until: null,
      expired_at: now,
    })
    .where('id', 'in', lapsed)
    .execute();
  return lapsed;
}

/**
 * Подписка `alias` даёт доступ на момент `now` — `subscriptionAccessEnd(s) > now` на SQL
 * (обход access.recompute). Тест сверяет его с @tema/domain.
 */
export function subscriptionGivesAccess(alias: string, now: Date): RawBuilder<boolean> {
  const column = (name: string) => sql.ref(`${alias}.${name}`);
  return sql<boolean>`(
    (${column('status')} = 'active' AND ${column('current_period_end')}
      + CASE WHEN ${column('auto_renew')}
          THEN make_interval(secs => ${RENEWAL_GRACE_MS / 1000}) ELSE interval '0' END > ${now})
    OR (${column('status')} = 'past_due'
      AND GREATEST(${column('current_period_end')}, ${column('grace_until')}) > ${now})
  )`;
}
