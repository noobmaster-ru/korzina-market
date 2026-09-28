import { type Kysely, sql } from 'kysely';

// Фото пользователя из Telegram в «Профиле» [9296] (PLAN §5.4 «Аватар», §10 `avatars.fetch`;
// решение заказчика 28.09.2026: фото — какое стоит у пользователя, хранится у нас; нет фото —
// пусто). `photo_url` из initData ведёт на t.me — из РФ он может быть недоступен, и CSP его не
// пропустит, — поэтому worker берёт фото через Bot API (ретранслятор, §13.2) и кладёт в S3 в РФ:
// `avatar_key` (колонка с этапа 0.3), размеры и ThumbHash.
// - `avatar_key` — только `avatars/<sha256>.<jpg|png>`: фото профиля лежат отдельно от картинок
//   каталога (`images/`), поэтому ссылаться на такой объект может только `user_identities`;
// - `avatar_file_unique_id` — `file_unique_id` Telegram: фото не менялось — не качаем заново;
// - `avatar_checked_at` — когда worker последний раз спрашивал Telegram: bootstrap ставит задачу,
//   если не спрашивали ни разу или больше недели назад (§10 «первый вход / раз в неделю»).
// Фото нет (или скрыто настройками приватности) — все поля аватара NULL, проверка записана.
//
// Прежнее фото — персональные данные, хранить его незачем (152-ФЗ, §15; решение заказчика
// 28.09.2026): как только строка перестаёт на него ссылаться — новое фото, «фото нет»,
// удаление identity или пользователя каскадом, — триггер ставит ключ в `avatar_cleanup`, а
// задача `avatars.cleanup` удаляет объект из S3, если на него больше никто не ссылается (одно
// фото бывает у двоих: ключ — хеш содержимого). Очередь — таблица, а не задача pg-boss: из
// триггера pg-boss не позвать, а триггер ловит любой путь, включая будущее удаление аккаунта.
//
// Миграция «заморожена во времени»: Kysely<unknown>.

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('user_identities')
    .addColumn('avatar_w', 'integer')
    .addColumn('avatar_h', 'integer')
    .addColumn('avatar_thumbhash', 'bytea')
    .addColumn('avatar_file_unique_id', 'text')
    .addColumn('avatar_checked_at', 'timestamptz')
    .execute();
  // `IS TRUE`: CHECK пропускает и NULL, а `avatar_w > 0` при пустой ширине — NULL, так что без
  // него прошло бы фото без размеров.
  await sql`
    ALTER TABLE user_identities ADD CONSTRAINT user_identities_avatar_check CHECK ((
      (avatar_key IS NULL AND avatar_w IS NULL AND avatar_h IS NULL
        AND avatar_thumbhash IS NULL AND avatar_file_unique_id IS NULL)
      OR (avatar_key LIKE 'avatars/%' AND avatar_w > 0 AND avatar_h > 0
        AND avatar_thumbhash IS NOT NULL AND avatar_file_unique_id IS NOT NULL)
    ) IS TRUE)
  `.execute(db);
  // Проверка «ссылается ли кто-то ещё» перед удалением объекта (avatars.cleanup).
  await sql`
    CREATE INDEX user_identities_avatar_key_idx ON user_identities (avatar_key)
    WHERE avatar_key IS NOT NULL
  `.execute(db);

  await db.schema
    .createTable('avatar_cleanup')
    .addColumn('key', 'text', (col) => col.primaryKey().check(sql`key LIKE 'avatars/%'`))
    .addColumn('queued_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute();
  // Блокировка ключа — та же, что у worker (apps/worker/src/avatars/storage.ts, строка
  // 'tema:avatar:' || ключ): очистка, которая сейчас проверяет ссылки на это фото, дождётся
  // COMMIT этой строки. Без неё она увидела бы прежнюю ссылку, оставила объект и сняла ключ с
  // очереди, а вставка ниже упёрлась бы в ещё не снятый ключ — фото осталось бы навсегда.
  await sql`
    CREATE FUNCTION user_identities_queue_avatar_cleanup() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.avatar_key IS NOT NULL
        AND (TG_OP = 'DELETE' OR NEW.avatar_key IS DISTINCT FROM OLD.avatar_key) THEN
        PERFORM pg_advisory_xact_lock(hashtext('tema:avatar:' || OLD.avatar_key));
        INSERT INTO avatar_cleanup (key) VALUES (OLD.avatar_key) ON CONFLICT (key) DO NOTHING;
      END IF;
      RETURN NULL;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER user_identities_queue_avatar_cleanup
    AFTER UPDATE OF avatar_key OR DELETE ON user_identities
    FOR EACH ROW EXECUTE FUNCTION user_identities_queue_avatar_cleanup()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TRIGGER user_identities_queue_avatar_cleanup ON user_identities`.execute(db);
  await sql`DROP FUNCTION user_identities_queue_avatar_cleanup()`.execute(db);
  await db.schema.dropTable('avatar_cleanup').execute();
  await sql`DROP INDEX user_identities_avatar_key_idx`.execute(db);
  await sql`ALTER TABLE user_identities DROP CONSTRAINT user_identities_avatar_check`.execute(db);
  await db.schema
    .alterTable('user_identities')
    .dropColumn('avatar_w')
    .dropColumn('avatar_h')
    .dropColumn('avatar_thumbhash')
    .dropColumn('avatar_file_unique_id')
    .dropColumn('avatar_checked_at')
    .execute();
}
