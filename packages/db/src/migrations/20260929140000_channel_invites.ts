import { type Kysely, sql } from 'kysely';

// Одноразовые ссылки в закрытый канал (PLAN §7.4, §9 `channel_invites`; этап 4.5). Строка —
// ссылка, которую бот создал пользователю (`createChatInviteLink`, member_limit = 1, без срока),
// когда у того появился доступ. `chat_id` — канал на момент выдачи (TG_CHANNEL_ID): сменится
// канал — старые ссылки останутся за старым.
//
// Вход по ссылке (апдейт `chat_member`) — `used_by` (Telegram id вошедшего: ссылку могли
// переслать другому) и `used_at`, сразу за ним — отзыв (`revoked_at`): member_limit ограничивает
// только одновременных участников, вышедший освобождает место. При окончании доступа
// неиспользованные ссылки отзываются.
// Миграция «заморожена во времени»: Kysely<unknown>.

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('channel_invites')
    .addColumn('invite_link', 'text', (col) => col.primaryKey())
    .addColumn('user_id', 'uuid', (col) => col.notNull().references('users.id').onDelete('cascade'))
    .addColumn('chat_id', 'bigint', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('used_by', 'bigint')
    .addColumn('used_at', 'timestamptz')
    .addColumn('revoked_at', 'timestamptz')
    .addCheckConstraint('channel_invites_invite_link_check', sql`invite_link ~ '^https://'`)
    .addCheckConstraint('channel_invites_used_check', sql`(used_by IS NULL) = (used_at IS NULL)`)
    .execute();
  // Открытые ссылки пользователя в канале: повтор выдачи и отзыв при окончании доступа.
  await sql`
    CREATE INDEX channel_invites_open_idx ON channel_invites (user_id, chat_id)
    WHERE used_at IS NULL AND revoked_at IS NULL
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('channel_invites').execute();
}
