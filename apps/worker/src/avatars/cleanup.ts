import type { Database } from '@tema/db';
import type { S3Client } from '@tema/storage/s3';
import type { Logger } from '../logger.ts';
import { lockAvatarKey } from './storage.ts';

// `avatars.cleanup` (PLAN §5.4 «Аватар», §10; 152-ФЗ, §15; решение заказчика 28.09.2026):
// прежние фото профиля — из S3. Ключ ставит в `avatar_cleanup` триггер БД, когда строка
// `user_identities` перестаёт на него ссылаться: новое фото, «фото нет», удаление identity или
// пользователя (миграция 20260928100000). Задача по расписанию разбирает очередь по ключу за
// транзакцию: блокировка ключа (storage.ts) → на фото ещё кто-то ссылается (одно фото бывает
// у двоих) — объект остаётся, иначе удаляется из S3 → ключ снимается с очереди. Сбой S3
// откатывает транзакцию: ключ остаётся в очереди, задача падает и повторяется.
// Копии в nginx-кэше (пресет `avatar`) лежат в своей зоне и уходят через 7 дней без запросов
// (infra/nginx-imgcache): адрес прежнего фото после смены приложение больше не получает.

/** Ключей за один запуск; остальные — следующим. */
export const AVATARS_CLEANUP_BATCH = 500;

export interface AvatarsCleanupContext {
  readonly db: Database;
  readonly s3: S3Client;
  readonly logger: Logger;
}

export interface AvatarsCleanupResult {
  /** Удалено из S3. */
  readonly deleted: number;
  /** Фото ещё стоит у кого-то в профиле — объект оставлен. */
  readonly kept: number;
}

type KeyOutcome = 'deleted' | 'kept' | 'empty';

/** Разбирает очередь, не больше `limit` ключей. Ошибка S3 или БД — наружу (повтор pg-boss). */
export async function runAvatarsCleanup(
  ctx: AvatarsCleanupContext,
  { limit = AVATARS_CLEANUP_BATCH }: { readonly limit?: number } = {},
): Promise<AvatarsCleanupResult> {
  let deleted = 0;
  let kept = 0;
  while (deleted + kept < limit) {
    const outcome = await ctx.db.transaction().execute(async (trx): Promise<KeyOutcome> => {
      // SKIP LOCKED: запуски, наложившиеся друг на друга, не берут один ключ.
      const next = await trx
        .selectFrom('avatar_cleanup')
        .select('key')
        .orderBy('queued_at')
        .orderBy('key')
        .limit(1)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      if (next === undefined) return 'empty';
      // Ждём транзакции, которые сейчас пишут или отпускают это фото: ссылки ниже — после них.
      await lockAvatarKey(trx, next.key);
      const inUse = await trx
        .selectFrom('user_identities')
        .select('id')
        .where('avatar_key', '=', next.key)
        .limit(1)
        .executeTakeFirst();
      if (inUse === undefined) await ctx.s3.deleteObject(next.key);
      await trx.deleteFrom('avatar_cleanup').where('key', '=', next.key).execute();
      return inUse === undefined ? 'deleted' : 'kept';
    });
    if (outcome === 'empty') break;
    if (outcome === 'deleted') deleted += 1;
    else kept += 1;
  }
  if (deleted + kept > 0) {
    ctx.logger.info({ deleted, kept }, 'avatars.cleanup: прежние фото профиля разобраны');
  }
  return { deleted, kept };
}
