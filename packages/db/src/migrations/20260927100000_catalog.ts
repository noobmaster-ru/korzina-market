import { type Kysely, sql } from 'kysely';

// Каталог этапа 1.1 (PLAN §9, §6.3): категории, плитки, поставщики, товары, фото, избранное,
// FAQ приложения, журнал открытия контактов. Миграция «заморожена во времени»: Kysely<unknown>,
// без импорта кода пакета; значения CHECK продублированы из src/enums.ts (сверяет test/schema).
//
// Инварианты дерева категорий держат триггеры, а не только CatalogWriter: запись в каталог
// придёт и из будущего импорта [решение 1]. Ошибки триггеров — SQLSTATE 23514 (check_violation)
// с именем ограничения, как у обычного CHECK: API отвечает на них 400 одинаково.

export async function up(db: Kysely<unknown>): Promise<void> {
  // ─── Поиск (§6.3): своя конфигурация `ru` = russian + unaccent ───────────────
  // unaccent и pg_trgm — trusted-расширения: владельцу БД суперпользователь не нужен.
  await sql`CREATE EXTENSION IF NOT EXISTS unaccent`.execute(db);
  await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`.execute(db);
  // unaccent перед стеммером: «ё» → «е», «Ёлка» находится по «елка». Латиница с диакритикой
  // парсером относится к word/hword — тоже проходит через unaccent.
  await sql`CREATE TEXT SEARCH CONFIGURATION ru (COPY = pg_catalog.russian)`.execute(db);
  await sql`
    ALTER TEXT SEARCH CONFIGURATION ru
      ALTER MAPPING FOR hword, hword_part, word WITH unaccent, russian_stem
  `.execute(db);

  // ─── categories: 2 уровня [скрин 9297–9299] ───────────────────────────────
  await db.schema
    .createTable('categories')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // NULL — корневая (плитка, чип фильтра поставщиков 9315); иначе подкатегория (9299).
    .addColumn('parent_id', 'uuid', (col) => col.references('categories.id').onDelete('restrict'))
    .addColumn('title', 'text', (col) => col.notNull())
    // Картинка подкатегории (пресет thumb); NULL — плейсхолдер [скрин 9299].
    .addColumn('image_key', 'text')
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('categories_title_check', sql`btrim(title) <> ''`)
    .addCheckConstraint('categories_parent_check', sql`parent_id <> id`)
    .execute();
  await sql`CREATE INDEX categories_parent_idx ON categories (parent_id, sort_order, id)`.execute(
    db,
  );

  // ─── tiles: один набор и порядок для главной и каталога [скрин 9294/9297] ──────
  await db.schema
    .createTable('tiles')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('title', 'text', (col) => col.notNull())
    // NULL до бренд-ассетов заказчика (§19 п. 25): плейсхолдер плитки.
    .addColumn('image_key', 'text')
    .addColumn('target_type', 'text', (col) => col.notNull())
    // Только для target_type = 'category'. RESTRICT: плитку не оставить без категории.
    .addColumn('target_id', 'uuid', (col) => col.references('categories.id').onDelete('restrict'))
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('tiles_title_check', sql`btrim(title) <> ''`)
    .addCheckConstraint(
      'tiles_target_type_check',
      sql`target_type IN ('category', 'promo', 'suppliers')`,
    )
    .addCheckConstraint(
      'tiles_target_check',
      sql`(target_type = 'category') = (target_id IS NOT NULL)`,
    )
    .execute();
  await sql`CREATE INDEX tiles_order_idx ON tiles (sort_order, id)`.execute(db);
  await sql`CREATE INDEX tiles_target_idx ON tiles (target_id) WHERE target_id IS NOT NULL`.execute(
    db,
  );

  // ─── suppliers [скрин 9314–9317] ───────────────────────────────────────────
  await db.schema
    .createTable('suppliers')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // Как есть, с emoji [9314], в NFC (§6.2).
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    // Аватар: ключ обработанного оригинала в S3 и его размеры (пресеты supplier-thumb и
    // supplier-hero, §5.4). NULL — иконка магазина [9316].
    .addColumn('avatar_key', 'text')
    .addColumn('avatar_w', 'integer')
    .addColumn('avatar_h', 'integer')
    .addColumn('avatar_thumbhash', 'bytea')
    // Порядок у конкурента не алфавитный: sort_order, затем имя (§19 п. 36).
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('source', 'text', (col) => col.notNull().defaultTo('manual'))
    .addColumn('external_ref', 'text')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('suppliers_name_check', sql`btrim(name) <> '' AND name IS NFC NORMALIZED`)
    .addCheckConstraint('suppliers_source_check', sql`source IN ('manual', 'import')`)
    // Аватар целиком или никак: без размеров не построить supplier-hero (ширина по пропорциям).
    .addCheckConstraint(
      'suppliers_avatar_check',
      sql`(avatar_key IS NULL AND avatar_w IS NULL AND avatar_h IS NULL AND avatar_thumbhash IS NULL)
        OR (avatar_key IS NOT NULL AND avatar_w > 0 AND avatar_h > 0 AND avatar_thumbhash IS NOT NULL)`,
    )
    .execute();
  // Список поставщиков [9314]: keyset по (sort_order, name, id) среди активных.
  await sql`
    CREATE INDEX suppliers_list_idx ON suppliers (sort_order, name, id) WHERE is_active
  `.execute(db);

  // ─── supplier_categories: только корневые категории [9315] ────────────────────
  await db.schema
    .createTable('supplier_categories')
    .addColumn('supplier_id', 'uuid', (col) =>
      col.notNull().references('suppliers.id').onDelete('cascade'),
    )
    .addColumn('category_id', 'uuid', (col) =>
      col.notNull().references('categories.id').onDelete('cascade'),
    )
    .addPrimaryKeyConstraint('supplier_categories_pkey', ['supplier_id', 'category_id'])
    .execute();
  // Фильтр поставщиков по категориям (§6.2, ИЛИ — §19 п. 34).
  await sql`
    CREATE INDEX supplier_categories_category_idx ON supplier_categories (category_id, supplier_id)
  `.execute(db);

  // ─── supplier_contacts [скрин 9303] ────────────────────────────────────────
  await db.schema
    .createTable('supplier_contacts')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('supplier_id', 'uuid', (col) =>
      col.notNull().references('suppliers.id').onDelete('cascade'),
    )
    .addColumn('type', 'text', (col) => col.notNull())
    // Нормализованное значение (ссылка), см. validateContact в @tema/domain.
    .addColumn('value', 'text', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint(
      'supplier_contacts_type_check',
      sql`type IN ('telegram', 'website', 'vk', 'whatsapp', 'max', 'other')`,
    )
    .addCheckConstraint('supplier_contacts_value_check', sql`btrim(value) <> ''`)
    .execute();
  await sql`
    CREATE INDEX supplier_contacts_supplier_idx ON supplier_contacts (supplier_id, sort_order, id)
  `.execute(db);

  // ─── products (§9, §6.3) ───────────────────────────────────────────────────
  await db.schema
    .createTable('products')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // RESTRICT: поставщика с товарами не удалить — сначала архив товаров или is_active=false.
    .addColumn('supplier_id', 'uuid', (col) =>
      col.notNull().references('suppliers.id').onDelete('restrict'),
    )
    // Подкатегория (проверяет триггер products_before_write).
    .addColumn('category_id', 'uuid', (col) =>
      col.notNull().references('categories.id').onDelete('restrict'),
    )
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    // Деньги — bigint в минимальных единицах (§9): копейки. На экране — целые рубли.
    .addColumn('price_rub', 'bigint', (col) => col.notNull())
    // Старая цена [9318]: «Акции» — товары с ней (§19 п. 31), скидка и бейдж — по ней.
    .addColumn('old_price_rub', 'bigint')
    // Ручной флаг, со скидкой не связан (§19 п. 19, скрин 9321).
    .addColumn('is_hot', 'boolean', (col) => col.notNull().defaultTo(false))
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('draft'))
    .addColumn('source', 'text', (col) => col.notNull().defaultTo('manual'))
    .addColumn('external_ref', 'text')
    // title — A, description — B (§6.3). В PG18 generated по умолчанию виртуальные — STORED явно.
    // Emoji парсер пропускает как пробелы: в индекс они не попадают (§6.2).
    .addColumn('search_tsv', sql`tsvector`, (col) =>
      col
        .notNull()
        .generatedAlwaysAs(
          sql`setweight(to_tsvector('ru'::regconfig, title), 'A')
            || setweight(to_tsvector('ru'::regconfig, coalesce(description, '')), 'B')`,
        )
        .stored(),
    )
    // Имя поставщика, вес C (§6.3). Денормализуется триггерами из suppliers.name. В поиске
    // участвует только для пользователей с доступом [решение 5].
    .addColumn('supplier_tsv', sql`tsvector`, (col) => col.notNull().defaultTo(sql`''::tsvector`))
    // Ставит триггер при первой публикации; сортировка «Новинки» [9320].
    .addColumn('published_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('products_title_check', sql`btrim(title) <> ''`)
    .addCheckConstraint('products_price_check', sql`price_rub >= 0`)
    .addCheckConstraint('products_old_price_check', sql`old_price_rub > price_rub`)
    .addCheckConstraint('products_status_check', sql`status IN ('draft', 'published', 'archived')`)
    .addCheckConstraint('products_source_check', sql`source IN ('manual', 'import')`)
    .addCheckConstraint(
      'products_published_at_check',
      sql`status <> 'published' OR published_at IS NOT NULL`,
    )
    .execute();

  // Сортировки [9320] в подкатегории: «Новинки» и «Дешевле/Дороже» (обратный проход индекса).
  // id DESC — keyset-хвост для равных published_at (uuidv7 растёт со временем).
  await sql`
    CREATE INDEX products_category_new_idx
      ON products (category_id, status, published_at DESC, id DESC)
  `.execute(db);
  await sql`
    CREATE INDEX products_category_price_idx ON products (category_id, status, price_rub, id)
  `.execute(db);
  // «Акции» [9318]: частичные индексы под все три сортировки.
  await sql`
    CREATE INDEX products_promo_new_idx ON products (published_at DESC, id DESC)
      WHERE old_price_rub IS NOT NULL AND status = 'published'
  `.execute(db);
  await sql`
    CREATE INDEX products_promo_price_idx ON products (price_rub, id)
      WHERE old_price_rub IS NOT NULL AND status = 'published'
  `.execute(db);
  // «Горячие предложения» [9326]: /v1/hot/products.
  await sql`
    CREATE INDEX products_hot_idx ON products (published_at DESC, id DESC)
      WHERE is_hot AND status = 'published'
  `.execute(db);
  // Ассортимент поставщика [9317] и FK (RESTRICT при удалении поставщика).
  await sql`
    CREATE INDEX products_supplier_idx ON products (supplier_id, status, published_at DESC, id DESC)
  `.execute(db);
  // Поиск (§6.3): FTS и фолбэк pg_trgm (word_similarity: q <% lower(title)).
  await sql`CREATE INDEX products_search_tsv_idx ON products USING gin (search_tsv)`.execute(db);
  await sql`CREATE INDEX products_supplier_tsv_idx ON products USING gin (supplier_tsv)`.execute(
    db,
  );
  await sql`
    CREATE INDEX products_title_trgm_idx ON products USING gin (lower(title) gin_trgm_ops)
  `.execute(db);

  // ─── product_images ────────────────────────────────────────────────────────
  await db.schema
    .createTable('product_images')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('product_id', 'uuid', (col) =>
      col.notNull().references('products.id').onDelete('cascade'),
    )
    // Оригинал из загрузки админки (Uppy → S3), его читает images.process (§10).
    .addColumn('upload_key', 'text')
    // Обработанный оригинал: ключ по sha256 содержимого (§9), источник для imgproxy.
    .addColumn('s3_key', 'text')
    .addColumn('width', 'integer')
    .addColumn('height', 'integer')
    .addColumn('thumbhash', 'bytea')
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('pending'))
    // Причина failed — для админки; пользователю не показывается.
    .addColumn('error', 'text')
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint(
      'product_images_status_check',
      sql`status IN ('pending', 'ready', 'failed')`,
    )
    .addCheckConstraint(
      'product_images_ready_check',
      sql`status <> 'ready'
        OR (s3_key IS NOT NULL AND width > 0 AND height > 0 AND thumbhash IS NOT NULL)`,
    )
    .addCheckConstraint(
      'product_images_source_check',
      sql`upload_key IS NOT NULL OR s3_key IS NOT NULL`,
    )
    .execute();
  await sql`
    CREATE INDEX product_images_product_idx ON product_images (product_id, sort_order, id)
  `.execute(db);

  // ─── Избранное (§6.2): на сервере, CloudStorage ненадёжен ───────────────────
  for (const [table, target] of [
    ['favorite_products', 'products'],
    ['favorite_suppliers', 'suppliers'],
  ] as const) {
    await db.schema
      .createTable(table)
      .addColumn('user_id', 'uuid', (col) =>
        col.notNull().references('users.id').onDelete('cascade'),
      )
      .addColumn('target_id', 'uuid', (col) =>
        col.notNull().references(`${target}.id`).onDelete('cascade'),
      )
      .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
      .addPrimaryKeyConstraint(`${table}_pkey`, ['user_id', 'target_id'])
      .execute();
    // Для каскадного удаления товара/поставщика.
    await sql`CREATE INDEX ${sql.raw(`${table}_target_idx`)} ON ${sql.table(table)} (target_id)`.execute(
      db,
    );
  }

  // ─── faq_items: FAQ приложения [9306–9313] ─────────────────────────────────
  await db.schema
    .createTable('faq_items')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('question', 'text', (col) => col.notNull())
    // [{type: 'paragraph', text} | {type: 'bullets', items: [...]}], форма — src/json.ts.
    .addColumn('answer_blocks', 'jsonb', (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('faq_items_question_check', sql`btrim(question) <> ''`)
    .addCheckConstraint('faq_items_answer_blocks_check', sql`jsonb_typeof(answer_blocks) = 'array'`)
    .execute();
  await sql`CREATE INDEX faq_items_order_idx ON faq_items (sort_order, id)`.execute(db);

  // ─── contact_reveals: журнал открытия контактов (§6.4) ─────────────────────
  await db.schema
    .createTable('contact_reveals')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) => col.notNull().references('users.id').onDelete('cascade'))
    .addColumn('supplier_id', 'uuid', (col) =>
      col.notNull().references('suppliers.id').onDelete('cascade'),
    )
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute();
  // Алерт при аномалии: сколько открытий у пользователя / поставщика за окно.
  await sql`CREATE INDEX contact_reveals_user_idx ON contact_reveals (user_id, created_at)`.execute(
    db,
  );
  await sql`
    CREATE INDEX contact_reveals_supplier_idx ON contact_reveals (supplier_id, created_at)
  `.execute(db);

  // ─── Триггеры ──────────────────────────────────────────────────────────────

  // updated_at только при реальном изменении (как у user_identities). У products — свой
  // триггер: WHEN с NEW.* запрещён для таблиц с generated-колонками.
  for (const table of [
    'categories',
    'tiles',
    'suppliers',
    'supplier_contacts',
    'product_images',
    'faq_items',
  ]) {
    await sql`
      CREATE TRIGGER ${sql.raw(`${table}_set_updated_at`)}
      BEFORE UPDATE ON ${sql.table(table)}
      FOR EACH ROW
      WHEN (OLD.* IS DISTINCT FROM NEW.*)
      EXECUTE FUNCTION set_updated_at()
    `.execute(db);
  }

  // Дерево категорий: ровно 2 уровня; товары — только в подкатегориях; поставщики
  // привязываются только к корневым [9315]. Гонку двух параллельных правок одного узла
  // не закрываем: правки дерева — редкие действия админа.
  await sql`
    CREATE FUNCTION categories_check_tree() RETURNS trigger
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
  `.execute(db);
  await sql`
    CREATE TRIGGER categories_check_tree
    BEFORE INSERT OR UPDATE OF parent_id ON categories
    FOR EACH ROW EXECUTE FUNCTION categories_check_tree()
  `.execute(db);

  await sql`
    CREATE FUNCTION supplier_categories_check_root() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM categories c WHERE c.id = NEW.category_id AND c.parent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'поставщик привязывается только к корневой категории, % — подкатегория', NEW.category_id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'supplier_categories_root_check';
      END IF;
      RETURN NEW;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER supplier_categories_check_root
    BEFORE INSERT OR UPDATE OF category_id ON supplier_categories
    FOR EACH ROW EXECUTE FUNCTION supplier_categories_check_root()
  `.execute(db);

  // products: подкатегория, supplier_tsv из имени поставщика, published_at при первой
  // публикации, updated_at на каждом UPDATE. Нет поставщика — пустой tsvector, чтобы
  // наружу вышла ошибка FK (23503), а не NOT NULL.
  await sql`
    CREATE FUNCTION products_before_write() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'INSERT' OR NEW.category_id IS DISTINCT FROM OLD.category_id THEN
        IF EXISTS (SELECT 1 FROM categories c WHERE c.id = NEW.category_id AND c.parent_id IS NULL) THEN
          RAISE EXCEPTION 'товар привязывается только к подкатегории, % — корневая', NEW.category_id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'products_category_check';
        END IF;
      END IF;
      IF TG_OP = 'INSERT' OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id THEN
        NEW.supplier_tsv := coalesce(
          (SELECT setweight(to_tsvector('ru'::regconfig, s.name), 'C') FROM suppliers s WHERE s.id = NEW.supplier_id),
          ''::tsvector
        );
      END IF;
      IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
        NEW.published_at := now();
      END IF;
      IF TG_OP = 'UPDATE' THEN
        NEW.updated_at := now();
      END IF;
      RETURN NEW;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER products_before_write
    BEFORE INSERT OR UPDATE ON products
    FOR EACH ROW EXECUTE FUNCTION products_before_write()
  `.execute(db);

  // Переименование поставщика обновляет supplier_tsv его товаров.
  await sql`
    CREATE FUNCTION suppliers_sync_product_tsv() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE products
        SET supplier_tsv = setweight(to_tsvector('ru'::regconfig, NEW.name), 'C')
        WHERE supplier_id = NEW.id;
      RETURN NULL;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER suppliers_sync_product_tsv
    AFTER UPDATE OF name ON suppliers
    FOR EACH ROW
    WHEN (OLD.name IS DISTINCT FROM NEW.name)
    EXECUTE FUNCTION suppliers_sync_product_tsv()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [
    'contact_reveals',
    'faq_items',
    'favorite_suppliers',
    'favorite_products',
    'product_images',
    'products',
    'supplier_contacts',
    'supplier_categories',
    'suppliers',
    'tiles',
    'categories',
  ]) {
    await db.schema.dropTable(table).execute();
  }
  for (const fn of [
    'suppliers_sync_product_tsv',
    'products_before_write',
    'supplier_categories_check_root',
    'categories_check_tree',
  ]) {
    await sql`DROP FUNCTION ${sql.raw(fn)}()`.execute(db);
  }
  await sql`DROP TEXT SEARCH CONFIGURATION ru`.execute(db);
  await sql`DROP EXTENSION IF EXISTS pg_trgm`.execute(db);
  await sql`DROP EXTENSION IF EXISTS unaccent`.execute(db);
}
