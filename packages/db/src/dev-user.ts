import type { Kysely } from 'kysely';
import type { DB } from './generated/db.ts';

/**
 * Тестовый Telegram-пользователь для dev-окружения. Форма — как `user` в initData
 * (snake_case, WebAppUser): apps/api подписывает этим объектом dev-initData для мока Mini App,
 * а dev-сид создаёт для него пользователя с telegram-identity.
 * Id вымышленный; реальному аккаунту он может совпасть только случайно, в dev это не важно.
 */
export const DEV_TELEGRAM_USER = {
  id: 100_000_001,
  first_name: 'Dev',
  last_name: 'Korzina',
  username: 'tema_dev',
  language_code: 'ru',
  allows_write_to_pm: true,
} as const;

/**
 * Идемпотентно создаёт dev-пользователя (повторный запуск обновляет профиль identity).
 * Триал не стартует: как и в проде, он начинается только с /start (§6.1 п.4, §8.1).
 */
export async function seedDevUser(db: Kysely<DB>): Promise<{ userId: string }> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Dev seed must not run in production');
  }
  const profile = {
    username: DEV_TELEGRAM_USER.username,
    first_name: DEV_TELEGRAM_USER.first_name,
    last_name: DEV_TELEGRAM_USER.last_name,
    language_code: DEV_TELEGRAM_USER.language_code,
    allows_write_to_pm: DEV_TELEGRAM_USER.allows_write_to_pm,
  };

  return db.transaction().execute(async (trx) => {
    const existing = await trx
      .updateTable('user_identities')
      .set(profile)
      .where('platform', '=', 'telegram')
      .where('external_id', '=', DEV_TELEGRAM_USER.id)
      .returning('user_id')
      .executeTakeFirst();
    if (existing) return { userId: existing.user_id };

    const user = await trx
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('user_identities')
      .values({
        user_id: user.id,
        platform: 'telegram',
        external_id: DEV_TELEGRAM_USER.id,
        ...profile,
      })
      .execute();
    return { userId: user.id };
  });
}
