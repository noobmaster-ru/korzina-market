import type { Database } from '@tema/db';
import type { PlatformIdentity } from '@tema/platform';

// Пользователь бота по апдейту (PLAN §4.1, §6.1 п. 4, §7.1; этап 4.3): upsert по
// `user_identities (platform, external_id)`. То же делает bootstrap Mini App
// (apps/api/src/users.ts), но бот ещё отмечает, что пользователь запустил его и может получать
// сообщения: `bot_started_at` (первый /start), `allows_write_to_pm`, снятая блокировка.
//
// Гонка с первым bootstrap того же человека — как в API: второй INSERT identity упирается в
// UNIQUE(platform, external_id), наша транзакция откатывается вместе со своей строкой `users`,
// и мы повторяем обновление уже существующей identity.

/** Профиль из апдейта (`from` Telegram): те же поля, что у identity из launch-данных Mini App. */
export type BotUserProfile = Pick<
  PlatformIdentity,
  'platform' | 'externalId' | 'username' | 'firstName' | 'lastName' | 'languageCode'
>;

export interface BotUser {
  readonly userId: string;
  readonly identityId: string;
  /** Пользователь создан этим вызовом. */
  readonly created: boolean;
}

const MAX_ATTEMPTS = 3;

function profileColumns(profile: BotUserProfile) {
  return {
    username: profile.username,
    first_name: profile.firstName,
    last_name: profile.lastName,
    language_code: profile.languageCode,
  };
}

/**
 * Обновляет или создаёт пользователя по апдейту. `started` — апдейт — это /start: запоминаем
 * первый запуск бота; любой личный апдейт значит, что писать пользователю можно.
 */
export async function upsertBotUser(
  db: Database,
  profile: BotUserProfile,
  options: { readonly now: Date; readonly started: boolean },
): Promise<BotUser> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const existing = await db
      .updateTable('user_identities')
      .set((eb) => ({
        ...profileColumns(profile),
        allows_write_to_pm: true,
        bot_blocked_at: null,
        ...(options.started
          ? { bot_started_at: eb.fn.coalesce('bot_started_at', eb.val(options.now)) }
          : {}),
      }))
      .where('platform', '=', profile.platform)
      .where('external_id', '=', profile.externalId)
      .returning(['id', 'user_id'])
      .executeTakeFirst();
    if (existing !== undefined) {
      await db
        .updateTable('users')
        .set({ last_seen_at: options.now })
        .where('id', '=', existing.user_id)
        .execute();
      return { userId: existing.user_id, identityId: existing.id, created: false };
    }
    const created = await createWithIdentity(db, profile, options);
    if (created !== null) return created;
  }
  throw new Error(`upsertBotUser: identity не создана и не найдена за ${MAX_ATTEMPTS} попытки`);
}

class IdentityTakenError extends Error {
  override readonly name = 'IdentityTakenError';
}

async function createWithIdentity(
  db: Database,
  profile: BotUserProfile,
  options: { readonly now: Date; readonly started: boolean },
): Promise<BotUser | null> {
  try {
    return await db.transaction().execute(async (trx) => {
      const user = await trx
        .insertInto('users')
        .defaultValues()
        .returning('id')
        .executeTakeFirstOrThrow();
      const identity = await trx
        .insertInto('user_identities')
        .values({
          user_id: user.id,
          platform: profile.platform,
          external_id: profile.externalId,
          ...profileColumns(profile),
          allows_write_to_pm: true,
          bot_started_at: options.started ? options.now : null,
        })
        .onConflict((oc) => oc.columns(['platform', 'external_id']).doNothing())
        .returning('id')
        .executeTakeFirst();
      if (identity === undefined) throw new IdentityTakenError();
      return { userId: user.id, identityId: identity.id, created: true };
    });
  } catch (error) {
    if (error instanceof IdentityTakenError) return null;
    throw error;
  }
}
