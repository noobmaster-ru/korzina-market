import type { DB } from '@tema/db';
import { sql, type Transaction } from 'kysely';
import type { ImageKeyPrefix } from '../images/pipeline.ts';

// Фото профиля в S3 (PLAN §5.4 «Аватар»): общее у записи (`avatars.fetch`) и удаления
// (`avatars.cleanup`).

/**
 * Папка фото профиля в бакете. Отдельно от картинок каталога (`images/`): на такой объект может
 * ссылаться только `user_identities.avatar_key` (CHECK в миграции 20260928100000), поэтому
 * очистке достаточно проверить одну таблицу, и картинку каталога она не удалит.
 */
export const AVATAR_KEY_PREFIX = 'avatars/' satisfies ImageKeyPrefix;

/**
 * Блокировка ключа фото до конца транзакции. Одно фото бывает у двоих (ключ — хеш содержимого):
 * без неё очистка могла бы удалить объект между его записью в S3 и ссылкой на него из строки
 * другого пользователя. Запись берёт её на «положить в S3 + сослаться», очистка — на «проверить
 * ссылки + удалить», триггер очереди (миграция 20260928100000) — на «перестать ссылаться».
 * Строка ключа блокировки у всех троих одна: `'tema:avatar:' || ключ`.
 */
export async function lockAvatarKey(trx: Transaction<DB>, key: string): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`tema:avatar:${key}`}))`.execute(trx);
}
