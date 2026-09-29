import { type Database, loadAccessSources, type UserAccessSources } from '@tema/db';
import { type Access, type AccessState, resolveAccess } from '@tema/domain';

// Доступ пользователя под блокировкой строки `users` (PLAN §7.4, §8.1): его читают
// access.recompute, задачи канала и оплата (`applyPayment`). Блокировка ставит их в очередь друг
// за другом: удаление из канала не разминётся с выдачей ссылки, а пересчёт после оплаты дождётся
// удаления и выдаст новую ссылку. Источники доступа — триал и живые подписки — читает
// `loadAccessSources` (@tema/db), тот же запрос, что у API и бота; подписки меняются только
// под этой же блокировкой.

export interface LockedAccess {
  /** Запомненное состояние (`users.access_state`) — до пересчёта. */
  readonly accessState: AccessState;
  readonly sources: UserAccessSources;
  /** Доступ на момент `now` по источникам. */
  readonly access: Access;
}

/** Строка `users` под FOR UPDATE в транзакции `trx`; `undefined` — пользователя нет. */
export async function lockUserAccess(
  trx: Database,
  userId: string,
  now: Date,
): Promise<LockedAccess | undefined> {
  const sources = await loadAccessSources(trx, userId, { lock: true });
  if (sources === undefined) return undefined;
  return { accessState: sources.accessState, sources, access: resolveAccess(sources, now) };
}
