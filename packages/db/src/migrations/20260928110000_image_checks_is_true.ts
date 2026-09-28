import { type Kysely, sql } from 'kysely';

// Проверки картинок каталога не ловили пустые размеры (PLAN §9). CHECK выполнен, если выражение
// TRUE или NULL, а `avatar_w > 0` при пустой ширине — NULL. Поэтому поставщик с ключом аватара
// и ThumbHash, но без размеров, и фото товара в статусе ready без размеров проходили проверку.
// Теперь выражения обёрнуты в `(…) IS TRUE`, как user_identities_avatar_check (20260928100000);
// сами условия не меняются.
// Строк, которые новая проверка отвергнет, быть не должно: размеры пишет только images.process,
// вместе с ключом и ThumbHash. Если такие найдутся, миграция упадёт с именем проверки — фото
// нужно загрузить заново.
//
// Миграция «заморожена во времени»: Kysely<unknown>.

const CHECKS = [
  {
    table: 'suppliers',
    name: 'suppliers_avatar_check',
    expression: `(avatar_key IS NULL AND avatar_w IS NULL AND avatar_h IS NULL AND avatar_thumbhash IS NULL)
      OR (avatar_key IS NOT NULL AND avatar_w > 0 AND avatar_h > 0 AND avatar_thumbhash IS NOT NULL)`,
  },
  {
    table: 'product_images',
    name: 'product_images_ready_check',
    expression: `status <> 'ready'
      OR (s3_key IS NOT NULL AND width > 0 AND height > 0 AND thumbhash IS NOT NULL)`,
  },
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const { table, name, expression } of CHECKS) {
    await sql`ALTER TABLE ${sql.table(table)} DROP CONSTRAINT ${sql.raw(name)}`.execute(db);
    await sql`
      ALTER TABLE ${sql.table(table)} ADD CONSTRAINT ${sql.raw(name)}
      CHECK ((${sql.raw(expression)}) IS TRUE)
    `.execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const { table, name, expression } of CHECKS) {
    await sql`ALTER TABLE ${sql.table(table)} DROP CONSTRAINT ${sql.raw(name)}`.execute(db);
    await sql`
      ALTER TABLE ${sql.table(table)} ADD CONSTRAINT ${sql.raw(name)} CHECK (${sql.raw(expression)})
    `.execute(db);
  }
}
