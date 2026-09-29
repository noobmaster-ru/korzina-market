import { type Kysely, sql } from 'kysely';

// B8 «автосписание не прошло» (PLAN §7.2, §8.3 «Автопродление»; этап 5.3): учёт в
// `notifications_sent` — одно B8 на неудачный платёж (`ref` — `payments.id`). Миграция
// «заморожена во времени»: значения CHECK продублированы из src/enums.ts.

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE notifications_sent DROP CONSTRAINT notifications_sent_kind_check`.execute(
    db,
  );
  await sql`
    ALTER TABLE notifications_sent ADD CONSTRAINT notifications_sent_kind_check
    CHECK (kind IN ('b1', 'b3', 'b4', 'b6', 'b8', 'invite'))
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM notifications_sent WHERE kind = 'b8'`.execute(db);
  await sql`ALTER TABLE notifications_sent DROP CONSTRAINT notifications_sent_kind_check`.execute(
    db,
  );
  await sql`
    ALTER TABLE notifications_sent ADD CONSTRAINT notifications_sent_kind_check
    CHECK (kind IN ('b1', 'b3', 'b4', 'b6', 'invite'))
  `.execute(db);
}
