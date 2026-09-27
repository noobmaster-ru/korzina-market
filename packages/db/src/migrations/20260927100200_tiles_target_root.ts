import { type Kysely, sql } from 'kysely';

// Плитка ведёт только на корневую категорию (§9 `tiles`, экран категории с подкатегориями
// [9298]). CatalogWriter проверял это только при записи плитки, а корневую категорию с плиткой
// можно было перенести в подкатегории (ревью этапа 1): плитка вела на подкатегорию, и её экран
// открывался пустым. Теперь инвариант держат триггеры с обеих сторон, как у поставщиков
// (`supplier_categories_root_check`): запись в каталог придёт и из будущего импорта [решение 1].
// Ошибка — SQLSTATE 23514 с ограничением `tiles_target_root_check`, API отвечает 400.
//
// Гонку «перенос категории ↔ новая плитка» закрывает FOR SHARE в триггере плиток: UPDATE
// категории держит блокировку строки, плитка ждёт COMMIT и перечитывает её (READ COMMITTED);
// в обратном порядке UPDATE ждёт плитку, а триггер дерева видит её уже закоммиченной.
// Существующие строки не перепроверяются: CatalogWriter и раньше не давал завести плитку на
// подкатегорию.

/** categories_check_tree из 20260927100000_catalog плюс проверка плиток. */
const CHECK_TREE_WITH_TILES = sql`
  CREATE OR REPLACE FUNCTION categories_check_tree() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.parent_id IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM categories p WHERE p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'категория % вложена в подкатегорию: допустимо 2 уровня', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_depth_check';
      END IF;
      IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM categories c WHERE c.parent_id = NEW.id) THEN
        RAISE EXCEPTION 'у категории % есть подкатегории: она не может стать подкатегорией', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_depth_check';
      END IF;
      IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM supplier_categories sc WHERE sc.category_id = NEW.id) THEN
        RAISE EXCEPTION 'к категории % привязаны поставщики: она должна остаться корневой', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'supplier_categories_root_check';
      END IF;
      IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM tiles t WHERE t.target_id = NEW.id) THEN
        RAISE EXCEPTION 'на категорию % ведёт плитка: она должна остаться корневой', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'tiles_target_root_check';
      END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.parent_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM products p WHERE p.category_id = NEW.id) THEN
      RAISE EXCEPTION 'в категории % есть товары: она должна остаться подкатегорией', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'products_category_check';
    END IF;
    RETURN NEW;
  END
  $$
`;

/** Тело из 20260927100000_catalog — для down. */
const CHECK_TREE_ORIGINAL = sql`
  CREATE OR REPLACE FUNCTION categories_check_tree() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.parent_id IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM categories p WHERE p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'категория % вложена в подкатегорию: допустимо 2 уровня', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_depth_check';
      END IF;
      IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM categories c WHERE c.parent_id = NEW.id) THEN
        RAISE EXCEPTION 'у категории % есть подкатегории: она не может стать подкатегорией', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_depth_check';
      END IF;
      IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM supplier_categories sc WHERE sc.category_id = NEW.id) THEN
        RAISE EXCEPTION 'к категории % привязаны поставщики: она должна остаться корневой', NEW.id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'supplier_categories_root_check';
      END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.parent_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM products p WHERE p.category_id = NEW.id) THEN
      RAISE EXCEPTION 'в категории % есть товары: она должна остаться подкатегорией', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'products_category_check';
    END IF;
    RETURN NEW;
  END
  $$
`;

export async function up(db: Kysely<unknown>): Promise<void> {
  await CHECK_TREE_WITH_TILES.execute(db);
  await sql`
    CREATE FUNCTION tiles_check_target_root() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE
      target_parent uuid;
    BEGIN
      IF NEW.target_id IS NULL THEN
        RETURN NEW;
      END IF;
      SELECT c.parent_id INTO target_parent FROM categories c WHERE c.id = NEW.target_id FOR SHARE;
      -- Нет категории — ошибку FK (23503) даст внешний ключ tiles_target_id_fkey.
      IF FOUND AND target_parent IS NOT NULL THEN
        RAISE EXCEPTION 'плитка ведёт только на корневую категорию, % — подкатегория', NEW.target_id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'tiles_target_root_check';
      END IF;
      RETURN NEW;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER tiles_check_target_root
    BEFORE INSERT OR UPDATE OF target_id ON tiles
    FOR EACH ROW EXECUTE FUNCTION tiles_check_target_root()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TRIGGER tiles_check_target_root ON tiles`.execute(db);
  await sql`DROP FUNCTION tiles_check_target_root()`.execute(db);
  await CHECK_TREE_ORIGINAL.execute(db);
}
