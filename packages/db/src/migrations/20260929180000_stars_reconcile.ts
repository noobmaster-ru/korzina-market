import { type Kysely, sql } from 'kysely';

// Сверка Stars (PLAN §8.4 п. 5, §10 `stars.reconcile`; этап 5.4): `getStarTransactions` отдаёт
// транзакции бота от старых к новым по смещению, без общего числа. Сверка продолжает с
// сохранённого смещения, а не перечитывает всю историю. Миграция «заморожена во времени».

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('app_settings')
    .addColumn('stars_transactions_offset', 'integer', (col) => col.notNull().defaultTo(0))
    .execute();
  await db.schema
    .alterTable('app_settings')
    .addCheckConstraint('app_settings_stars_offset_check', sql`stars_transactions_offset >= 0`)
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('app_settings').dropColumn('stars_transactions_offset').execute();
}
