import { type Kysely, sql } from 'kysely';

// Импорт каталога (PLAN §9 «Задел под импорт»; импорт Садовода, 30.09.2026): поставщик и товар
// из внешнего источника находятся по `external_ref` (канал, пост). Уникальность — только у
// импортированных строк: у ручных `external_ref` нет. Повторный запуск импорта находит уже
// загруженное, а гонка двух запусков упирается в индекс, а не создаёт дубль. Миграция
// «заморожена во времени».

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE UNIQUE INDEX suppliers_import_ref_key ON suppliers (external_ref)
    WHERE source = 'import' AND external_ref IS NOT NULL
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX products_import_ref_key ON products (external_ref)
    WHERE source = 'import' AND external_ref IS NOT NULL
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX products_import_ref_key`.execute(db);
  await sql`DROP INDEX suppliers_import_ref_key`.execute(db);
}
