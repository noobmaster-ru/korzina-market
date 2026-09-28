import type { Currency, Database } from '@tema/db';
import type { Platform, PlatformIdentity } from '@tema/platform';
import type { StoredImage } from './catalog/photos.ts';

/** Пользователь и его identity той платформы, через которую он вошёл (§4.1). */
export interface SignedInUser {
  readonly id: string;
  readonly currency: Currency;
  readonly identity: {
    /** `user_identities.id`: по нему worker загружает фото (`avatars.fetch`, §10). */
    readonly id: string;
    readonly platform: Platform;
    readonly username: string | null;
    readonly firstName: string | null;
    readonly lastName: string | null;
    readonly languageCode: string | null;
    readonly allowsWriteToPm: boolean;
    readonly botStartedAt: Date | null;
    /** Фото профиля в S3 (§5.4 «Аватар»); у пользователя без фото ключ — `null`. */
    readonly avatar: StoredImage;
    /** Когда worker последний раз спрашивал платформу о фото; `null` — ещё ни разу. */
    readonly avatarCheckedAt: Date | null;
  };
  /** Пользователь создан этим вызовом. */
  readonly created: boolean;
}

// Сколько раз повторяем «обновить → создать», если параллельный запрос создал identity
// между нашими шагами. Второй попытки хватает всегда, кроме удаления пользователя в этот момент.
const MAX_ATTEMPTS = 3;

/**
 * Upsert пользователя по `user_identities (platform, external_id)` при bootstrap (§6.1 п. 4):
 * - identity есть — обновляем профиль и `users.last_seen_at`;
 * - identity нет — создаём `users` и `user_identities` в одной транзакции.
 * Триал здесь не стартует: только на первом /start (§6.1 п. 4, решение 7).
 *
 * Гонка двух первых bootstrap одного человека: второй INSERT identity упирается в
 * UNIQUE(platform, external_id) и ждёт первую транзакцию (ON CONFLICT DO NOTHING). Тогда
 * наша транзакция откатывается вместе со своей строкой `users`, и мы повторяем обновление
 * уже существующей identity. Второй строки `users` не остаётся.
 */
export async function upsertUserByIdentity(
  db: Database,
  identity: PlatformIdentity,
): Promise<SignedInUser> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const existing = await updateExisting(db, identity);
    if (existing) return existing;
    const created = await createWithIdentity(db, identity);
    if (created) return created;
  }
  throw new Error(
    `upsertUserByIdentity: identity не создана и не найдена за ${MAX_ATTEMPTS} попытки`,
  );
}

// Профиль из launch-данных. `null` в полях профиля — явное значение (пользователь убрал
// username), а `allowsWriteToPm: null` — «платформа не сообщает», тогда колонку не трогаем.
function profileColumns(identity: PlatformIdentity) {
  return {
    username: identity.username,
    first_name: identity.firstName,
    last_name: identity.lastName,
    language_code: identity.languageCode,
    ...(identity.allowsWriteToPm === null ? {} : { allows_write_to_pm: identity.allowsWriteToPm }),
  };
}

const IDENTITY_COLUMNS = [
  'id as identity_id',
  'user_id',
  'platform',
  'username',
  'first_name',
  'last_name',
  'language_code',
  'allows_write_to_pm',
  'bot_started_at',
  'avatar_key',
  'avatar_w',
  'avatar_h',
  'avatar_thumbhash',
  'avatar_checked_at',
] as const;

interface IdentityRow {
  readonly identity_id: string;
  readonly platform: Platform;
  readonly username: string | null;
  readonly first_name: string | null;
  readonly last_name: string | null;
  readonly language_code: string | null;
  readonly allows_write_to_pm: boolean;
  readonly bot_started_at: Date | null;
  readonly avatar_key: string | null;
  readonly avatar_w: number | null;
  readonly avatar_h: number | null;
  readonly avatar_thumbhash: Buffer | null;
  readonly avatar_checked_at: Date | null;
}

function toSignedInUser(
  user: { readonly id: string; readonly currency: Currency },
  identity: IdentityRow,
  created: boolean,
): SignedInUser {
  return {
    id: user.id,
    currency: user.currency,
    identity: {
      id: identity.identity_id,
      platform: identity.platform,
      username: identity.username,
      firstName: identity.first_name,
      lastName: identity.last_name,
      languageCode: identity.language_code,
      allowsWriteToPm: identity.allows_write_to_pm,
      botStartedAt: identity.bot_started_at,
      avatar: {
        key: identity.avatar_key,
        width: identity.avatar_w,
        height: identity.avatar_h,
        thumbhash: identity.avatar_thumbhash,
      },
      avatarCheckedAt: identity.avatar_checked_at,
    },
    created,
  };
}

// Один запрос (data-modifying CTE): обновление identity и last_seen_at атомарно и за один
// RTT до БД — это самый частый путь bootstrap.
async function updateExisting(
  db: Database,
  identity: PlatformIdentity,
): Promise<SignedInUser | null> {
  const row = await db
    .with('identity', (qb) =>
      qb
        .updateTable('user_identities')
        .set(profileColumns(identity))
        .where('platform', '=', identity.platform)
        .where('external_id', '=', identity.externalId)
        .returning(IDENTITY_COLUMNS),
    )
    .updateTable('users')
    .from('identity')
    .set((eb) => ({ last_seen_at: eb.fn<Date>('now') }))
    .whereRef('users.id', '=', 'identity.user_id')
    .returning([
      'users.id',
      'users.currency',
      'identity.platform',
      'identity.username',
      'identity.first_name',
      'identity.last_name',
      'identity.language_code',
      'identity.allows_write_to_pm',
      'identity.bot_started_at',
      'identity.identity_id',
      'identity.avatar_key',
      'identity.avatar_w',
      'identity.avatar_h',
      'identity.avatar_thumbhash',
      'identity.avatar_checked_at',
    ])
    .executeTakeFirst();
  return row ? toSignedInUser(row, row, false) : null;
}

/** Откат транзакции создания: identity успел создать параллельный запрос. */
class IdentityTakenError extends Error {
  override readonly name = 'IdentityTakenError';
}

async function createWithIdentity(
  db: Database,
  identity: PlatformIdentity,
): Promise<SignedInUser | null> {
  try {
    return await db.transaction().execute(async (trx) => {
      const user = await trx
        .insertInto('users')
        .defaultValues()
        .returning(['id', 'currency'])
        .executeTakeFirstOrThrow();
      const inserted = await trx
        .insertInto('user_identities')
        .values({
          user_id: user.id,
          platform: identity.platform,
          external_id: identity.externalId,
          ...profileColumns(identity),
        })
        .onConflict((oc) => oc.columns(['platform', 'external_id']).doNothing())
        .returning(IDENTITY_COLUMNS)
        .executeTakeFirst();
      if (!inserted) {
        throw new IdentityTakenError();
      }
      return toSignedInUser(user, inserted, true);
    });
  } catch (error) {
    if (error instanceof IdentityTakenError) return null;
    throw error;
  }
}
