import { type Database, enqueueOutbox, type PgBossSender } from '@tema/db';
import { type AccessState, accessUntil, resolveAccess } from '@tema/domain';
import type { Logger } from '../logger.ts';

// access.recompute (PLAN §8.1, §10; этап 4.3): переходы `users.access_state`. Доступ считает одна
// функция `resolveAccess` (@tema/domain) — ею же пользуется API; здесь — только запоминание
// состояния и последствия перехода:
// - доступ закончился — B4 «предложение оплатить», один раз на каждое окончание доступа
//   (`notifications_sent` b4 с `ref` — конец доступа); кик из канала — этап 4.5;
// - доступ появился — ссылка в канал (этап 4.5). Триал бот начинает сам и сам ставит состояние
//   `trial` в той же транзакции (apps/bot), поэтому здесь это случай оплаты (этап 5) и сверки.
// Время доступа кончается само, без события: раз в 5 минут `sweepAccess` находит тех, у кого
// в `access_state` ещё есть доступ, а по данным — уже нет.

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
  return ctx.db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom('users')
      .select(['trial_ends_at', 'access_state'])
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    if (user === undefined) return null;
    // Подписки добавит этап 5.1 (`subscriptions` в `resolveAccess` и `accessUntil`).
    const sources = { trialEndsAt: user.trial_ends_at };
    const access = resolveAccess(sources, now);
    if (access.state === user.access_state) return null;
    await trx
      .updateTable('users')
      .set({ access_state: access.state, access_state_changed_at: now })
      .where('id', '=', userId)
      .execute();

    const hadAccess = user.access_state !== 'inactive';
    if (hadAccess && !access.hasAccess) {
      // Конец доступа — ключ уведомления: доступ, закончившийся позже (после оплаты), — новое B4.
      const ended = accessUntil(sources) ?? now;
      await enqueueOutbox(ctx.boss, trx, {
        user_id: userId,
        kind: 'b4',
        priority: 'background',
        notification: { kind: 'b4', ref: ended.toISOString() },
      });
    }
    const transition = { userId, from: user.access_state, to: access.state };
    ctx.logger.info(transition, 'access.recompute: состояние доступа изменилось');
    return transition;
  });
}

/** Сколько пользователей пересчитывает один запуск по расписанию. */
export const SWEEP_BATCH = 500;

/**
 * Доступ, который кончился по времени: в `access_state` он ещё есть, а триал уже прошёл.
 * Этап 5 добавит сюда оплаченные периоды (`subscriptions`).
 */
export async function sweepAccess(ctx: RecomputeContext): Promise<{ readonly changed: number }> {
  const due = await ctx.db
    .selectFrom('users')
    .select('id')
    .where('access_state', '<>', 'inactive')
    .where((eb) => eb.or([eb('trial_ends_at', 'is', null), eb('trial_ends_at', '<=', ctx.now())]))
    .orderBy('trial_ends_at')
    .limit(SWEEP_BATCH)
    .execute();
  let changed = 0;
  for (const { id } of due) {
    if ((await recomputeUserAccess(ctx, id)) !== null) changed += 1;
  }
  return { changed };
}
