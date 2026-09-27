import { type Kysely, sql } from 'kysely';

// Ожидаемая загрузка картинки у сущностей без своей строки картинки: аватар поставщика,
// картинки категории и плитки (PLAN §10 images.process, §11). CatalogWriter ставит ключ
// загрузки в той же транзакции, что и задачу images.process, и обнуляет его при удалении
// картинки. Worker пишет результат, только если `upload_key` задачи совпадает с этим ключом
// (под FOR UPDATE), и обнуляет его после записи или окончательной ошибки. Так старая задача
// (повтор после сбоя S3, пока модератор загрузил новую картинку или удалил эту) не
// перезапишет более новую или удалённую картинку. У фото товара то же даёт строка
// `product_images` со статусом pending.
//
// Версия кэша каталога (§6.4, триггер bump_catalog_version из 20260927100100): ожидаемая
// загрузка в публичные ответы не попадает, поэтому её запись и сброс (привязка загрузки,
// ошибка обработки) версию не поднимают — иначе каждая привязка сбрасывала бы общий кэш
// каталога без видимых изменений. Для этих трёх таблиц триггер разделён: INSERT/DELETE — как
// раньше, UPDATE — только если изменилось что-то кроме `*_upload_key` и `updated_at`. Новые
// колонки по умолчанию учитываются (исключения перечислены явно), «забыть» версию нельзя.
// `updated_at` при этом меняется (set_updated_at): админка видит конец обработки и при
// повторной загрузке того же файла (ключ по sha256 не меняется, apps/admin use-media-record).
//
// Миграция «заморожена во времени»: Kysely<unknown>.

const COLUMNS = [
  ['suppliers', 'avatar_upload_key'],
  ['categories', 'image_upload_key'],
  ['tiles', 'image_upload_key'],
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const [table, column] of COLUMNS) {
    await db.schema.alterTable(table).addColumn(column, 'text').execute();
    await sql`DROP TRIGGER ${sql.raw(`${table}_bump_catalog_version`)} ON ${sql.table(table)}`.execute(
      db,
    );
    await sql`
      CREATE CONSTRAINT TRIGGER ${sql.raw(`${table}_bump_catalog_version`)}
      AFTER INSERT OR DELETE ON ${sql.table(table)}
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION bump_catalog_version()
    `.execute(db);
    // Литералы, а не параметры: в определении триггера параметров не бывает.
    await sql`
      CREATE CONSTRAINT TRIGGER ${sql.raw(`${table}_bump_catalog_version_update`)}
      AFTER UPDATE ON ${sql.table(table)}
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW
      WHEN (
        (to_jsonb(OLD) - ${sql.lit(column)} - 'updated_at')
          IS DISTINCT FROM (to_jsonb(NEW) - ${sql.lit(column)} - 'updated_at')
      )
      EXECUTE FUNCTION bump_catalog_version()
    `.execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const [table, column] of COLUMNS) {
    await sql`
      DROP TRIGGER ${sql.raw(`${table}_bump_catalog_version_update`)} ON ${sql.table(table)}
    `.execute(db);
    await sql`DROP TRIGGER ${sql.raw(`${table}_bump_catalog_version`)} ON ${sql.table(table)}`.execute(
      db,
    );
    // Как в 20260927100100_settings_and_admin.
    await sql`
      CREATE CONSTRAINT TRIGGER ${sql.raw(`${table}_bump_catalog_version`)}
      AFTER INSERT OR UPDATE OR DELETE ON ${sql.table(table)}
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION bump_catalog_version()
    `.execute(db);
    await db.schema.alterTable(table).dropColumn(column).execute();
  }
}
