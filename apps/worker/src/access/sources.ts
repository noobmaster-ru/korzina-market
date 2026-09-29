import type { Database } from '@tema/db';
import { type Access, type AccessSources, type AccessState, resolveAccess } from '@tema/domain';

// Доступ пользователя под блокировкой строки `users` (PLAN §7.4, §8.1): его читают
// access.recompute и задачи канала. Блокировка ставит их в очередь друг за другом: удаление из
// канала не разминётся с выдачей ссылки, а пересчёт после оплаты дождётся удаления и выдаст
// новую ссылку. Источники доступа — здесь, в одном месте: подписки добавит этап 5.1.

export interface LockedAccess {
  /** Запомненное состояние (`users.access_state`) — до пересчёта. */
  readonly accessState: AccessState;
  readonly sources: AccessSources;
  /** Доступ на момент `now` по источникам. */
  readonly access: Access;
}

/** Строка `users` под FOR UPDATE в транзакции `trx`; `undefined` — пользователя нет. */
export async function lockUserAccess(
  trx: Database,
  userId: string,
  now: Date,
): Promise<LockedAccess | undefined> {
  const user = await trx
    .selectFrom('users')
    .select(['trial_ends_at', 'access_state'])
    .where('id', '=', userId)
    .forUpdate()
    .executeTakeFirst();
  if (user === undefined) return undefined;
  // Подписки добавит этап 5.1 (`subscriptions` в `resolveAccess` и `accessUntil`).
  const sources: AccessSources = { trialEndsAt: user.trial_ends_at };
  return { accessState: user.access_state, sources, access: resolveAccess(sources, now) };
}
