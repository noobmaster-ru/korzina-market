import { type Kysely, sql } from 'kysely';

// Учёт уведомлений бота (PLAN §7.2, §9 `notifications_sent`; этап 4.6): «одно B1», «B3 ровно
// один раз», «B4 без дублей» (§18 п. 9). Строка ставится в той же транзакции, что и задача
// outbox.dispatch (@tema/db `enqueueOutbox`): UNIQUE (user_id, kind, ref) не даёт поставить
// уведомление второй раз, а задача pg-boss переживает простой worker — ни повторов, ни пропусков.
// Worker отмечает `sent_at` после отправки или `failure`, если отправить нельзя (бот
// заблокирован, чата нет, повторы исчерпаны) — такое уведомление больше не ставится.
//
// `ref` — чем уведомление отличается от прошлого того же вида: B1 — `trial`, B3 — `faq`, B4 —
// конец доступа (ISO), инвайт — ссылка. Значения `kind` продублированы из src/enums.ts
// (миграция «заморожена во времени»).

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('notifications_sent')
    .addColumn('user_id', 'uuid', (col) => col.notNull().references('users.id').onDelete('cascade'))
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('ref', 'text', (col) => col.notNull())
    .addColumn('queued_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('sent_at', 'timestamptz')
    .addColumn('failure', 'text')
    .addPrimaryKeyConstraint('notifications_sent_pkey', ['user_id', 'kind', 'ref'])
    .addCheckConstraint('notifications_sent_kind_check', sql`kind IN ('b1', 'b3', 'b4', 'invite')`)
    .addCheckConstraint('notifications_sent_ref_check', sql`ref ~ '[^[:space:]]'`)
    .addCheckConstraint('notifications_sent_outcome_check', sql`sent_at IS NULL OR failure IS NULL`)
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('notifications_sent').execute();
}
