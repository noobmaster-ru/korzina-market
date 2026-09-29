import {
  type Database,
  enqueueOutbox,
  JOB_QUEUES,
  kyselyJobExecutor,
  type PgBossSender,
} from '@tema/db';
import { type AccessState, accessUntil } from '@tema/domain';
import { expireLapsedSubscriptions, subscriptionGivesAccess } from '../billing/subscriptions.ts';
import type { Logger } from '../logger.ts';
import { lockUserAccess } from './sources.ts';

// access.recompute (PLAN §8.1, §10; этапы 4.3, 4.5): переходы `users.access_state`. Доступ считает
// одна функция `resolveAccess` (@tema/domain) — ею же пользуется API; здесь — только запоминание
// состояния и последствия перехода, в той же транзакции:
// - доступ закончился — B4 «предложение оплатить», один раз на каждое окончание доступа
//   (`notifications_sent` b4 с `ref` — конец доступа), и `channel.kick` — удалить из канала;
// - доступ появился — `channel.invite`, ссылка в канал. Триал бот начинает сам и сам ставит
//   состояние `trial` и ссылку в той же транзакции (apps/bot), оплата — `applyPayment` (B6 со
//   ссылкой внутри, src/billing/apply-payment.ts); здесь это случай сверки и запоздалых событий.
// Подписки, которые больше не дают доступа, — в `expired` (src/billing/subscriptions.ts).
// Задачи канала перепроверяют доступ под блокировкой строки `users` (src/access/sources.ts).
// Время доступа кончается само, без события: раз в 5 минут `sweepAccess` находит тех, у кого
// в `access_state` ещё есть доступ, а по данным — уже нет, и отжившие подписки.

export interface RecomputeContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly logger: Logger;
  readonly now: () => Date;
}

export interface AccessTransition {
  readonly userId: string;
  readonly from: AccessState;
  readonly to: AccessState;
}

/** Пересчёт одного пользователя под блокировкой строки; `null` — состояние не изменилось. */
export async function recomputeUserAccess(
  ctx: RecomputeContext,
  userId: string,
): Promise<AccessTransition | null> {
  const now = ctx.now();
  return ctx.db.transaction().execute((trx) => recomputeInTransaction(ctx, trx, userId, now));
}

/**
 * То же в уже открытой транзакции `trx` — для тех, кто сам меняет источники доступа под
 * блокировкой строки `users` (возврат платежа, отказ автосписания). `notifyLoss: false` — B4 при
 * потере доступа не ставить: вызывающий уже поставил своё сообщение (B8 «автопродление
 * отключено» с кнопками оплаты), второе подряд было бы лишним.
 */
export async function recomputeInTransaction(
  ctx: RecomputeContext,
  trx: Database,
  userId: string,
  now: Date,
  options: { readonly notifyLoss?: boolean } = {},
): Promise<AccessTransition | null> {
  const locked = await lockUserAccess(trx, userId, now);
  if (locked === undefined) return null;
  await expireLapsedSubscriptions(trx, locked.sources.subscriptions, now);
  const { access, accessState, sources } = locked;
  if (access.state === accessState) return null;
  await trx
    .updateTable('users')
    .set({ access_state: access.state, access_state_changed_at: now })
    .where('id', '=', userId)
    .execute();

  const hadAccess = accessState !== 'inactive';
  if (hadAccess && !access.hasAccess) {
    // Конец доступа — ключ уведомления: доступ, закончившийся позже (после оплаты), — новое B4.
    const ended = accessUntil(sources) ?? now;
    if (options.notifyLoss !== false) {
      await enqueueOutbox(ctx.boss, trx, {
        user_id: userId,
        kind: 'b4',
        priority: 'background',
        notification: { kind: 'b4', ref: ended.toISOString() },
      });
    }
    await ctx.boss.send(
      JOB_QUEUES.channelKick,
      { user_id: userId },
      { db: kyselyJobExecutor(trx) },
    );
  } else if (!hadAccess && access.hasAccess) {
    await ctx.boss.send(
      JOB_QUEUES.channelInvite,
      { user_id: userId },
      { db: kyselyJobExecutor(trx) },
    );
  }
  const transition = { userId, from: accessState, to: access.state };
  ctx.logger.info(transition, 'access.recompute: состояние доступа изменилось');
  return transition;
}

/** Сколько пользователей пересчитывает один запуск по расписанию. */
export const SWEEP_BATCH = 500;

/**
 * Доступ, который кончился по времени: в `access_state` он ещё есть, а триал прошёл и ни одна
 * подписка его не даёт; и живые подписки, которые доступа уже не дают (перейдут в `expired`).
 */
export async function sweepAccess(ctx: RecomputeContext): Promise<{ readonly changed: number }> {
  const now = ctx.now();
  const ended = await ctx.db
    .selectFrom('users as u')
    .select('u.id')
    .where('u.access_state', '<>', 'inactive')
    .where((eb) => eb.or([eb('u.trial_ends_at', 'is', null), eb('u.trial_ends_at', '<=', now)]))
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('subscriptions as s')
            .select('s.id')
            .whereRef('s.user_id', '=', 'u.id')
            .where(subscriptionGivesAccess('s', now)),
        ),
      ),
    )
    .orderBy('u.trial_ends_at')
    .limit(SWEEP_BATCH)
    .execute();
  const lapsed = await ctx.db
    .selectFrom('subscriptions as s')
    .select('s.user_id as id')
    .distinct()
    .where('s.status', 'in', ['active', 'past_due'])
    .where(({ not }) => not(subscriptionGivesAccess('s', now)))
    .limit(SWEEP_BATCH)
    .execute();
  let changed = 0;
  for (const id of new Set([...ended, ...lapsed].map((row) => row.id))) {
    if ((await recomputeUserAccess(ctx, id)) !== null) changed += 1;
  }
  return { changed };
}
