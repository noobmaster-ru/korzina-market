import { type Kysely, sql } from 'kysely';

// «ТОП поставщики недели» на главной [9453] (этап 6.5, решение заказчика 30.09.2026): ручной
// флаг поставщика, как Hot у товара (§19 п. 19), ставит модератор в админке. В блоке — первые
// три видимых поставщика с флагом в порядке списка [9314]: `sort_order`, имя, id (§19 п. 36).
// Частичный индекс — под эту выборку: поставщиков с флагом единицы.
//
// Версию кэша каталога (§6.4) правка флага поднимает сама: UPDATE-триггер поставщиков учитывает
// новые колонки по умолчанию (миграция 20260927100300). Миграция «заморожена во времени».

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('suppliers')
    .addColumn('is_top', 'boolean', (col) => col.notNull().defaultTo(false))
    .execute();
  await sql`
    CREATE INDEX suppliers_top_idx ON suppliers (sort_order, name, id) WHERE is_top AND is_active
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX suppliers_top_idx`.execute(db);
  await db.schema.alterTable('suppliers').dropColumn('is_top').execute();
}
