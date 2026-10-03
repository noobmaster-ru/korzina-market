// PLAN §9/§13.1: разовый перенос только каталога в новый prod, без пользователей/оплат.
// Модуль получает уже подключённый pg.Client; credentials и транспорт не сохраняет.
export const CATALOG_TABLES = [
  'categories',
  'tiles',
  'suppliers',
  'supplier_categories',
  'supplier_contacts',
  'products',
  'product_images',
];

const COLUMNS = {
  categories: [
    'id',
    'parent_id',
    'title',
    'image_key',
    'image_upload_key',
    'sort_order',
    'is_active',
    'created_at',
    'updated_at',
  ],
  tiles: [
    'id',
    'title',
    'target_type',
    'target_id',
    'image_key',
    'image_upload_key',
    'sort_order',
    'created_at',
    'updated_at',
  ],
  suppliers: [
    'id',
    'name',
    'description',
    'avatar_key',
    'avatar_w',
    'avatar_h',
    'avatar_thumbhash',
    'avatar_upload_key',
    'is_active',
    'is_top',
    'sort_order',
    'source',
    'external_ref',
    'created_at',
    'updated_at',
  ],
  supplier_categories: ['supplier_id', 'category_id'],
  supplier_contacts: [
    'id',
    'supplier_id',
    'type',
    'value',
    'sort_order',
    'created_at',
    'updated_at',
  ],
  products: [
    'id',
    'supplier_id',
    'category_id',
    'title',
    'description',
    'price_rub',
    'old_price_rub',
    'is_hot',
    'status',
    'source',
    'external_ref',
    'published_at',
    'created_at',
    'updated_at',
  ],
  product_images: [
    'id',
    'product_id',
    'upload_key',
    's3_key',
    'status',
    'sort_order',
    'width',
    'height',
    'thumbhash',
    'error',
    'created_at',
    'updated_at',
  ],
};

export async function exportCatalog(db) {
  const tables = {};
  for (const table of CATALOG_TABLES) {
    const order = table === 'supplier_categories' ? 'supplier_id,category_id' : 'id';
    tables[table] = (
      await db.query(
        `SELECT to_jsonb(t) - 'search_tsv' - 'supplier_tsv' AS data FROM ${table} t ORDER BY ${order}`,
      )
    ).rows.map((row) => row.data);
  }
  return { format: 1, tables };
}

/** Сохраняем prod UUID начальных категорий/плиток, чтобы прежние URL оставались рабочими. */
export function prepareCatalogImport(source, target) {
  if (source.format !== 1 || target.format !== 1) throw new Error('Неизвестный формат каталога');
  for (const catalog of [source, target]) {
    if (Object.keys(catalog.tables).sort().join() !== [...CATALOG_TABLES].sort().join())
      throw new Error('Разрешены только семь таблиц каталога');
    for (const table of CATALOG_TABLES) {
      if (!Array.isArray(catalog.tables[table])) throw new Error('Неверный набор строк');
      const ids = new Set();
      for (const row of catalog.tables[table]) {
        if (Object.keys(row).sort().join() !== [...COLUMNS[table]].sort().join())
          throw new Error(`Неверные поля ${table}`);
        const id =
          table === 'supplier_categories' ? `${row.supplier_id}:${row.category_id}` : row.id;
        if (ids.has(id)) throw new Error(`Повторная строка ${table}`);
        ids.add(id);
      }
    }
  }
  for (const table of CATALOG_TABLES.filter((table) => !['categories', 'tiles'].includes(table))) {
    if (target.tables[table].length)
      throw new Error(`Prod уже содержит ${table}: bootstrap запрещён`);
  }
  if (!source.tables.products.length || !source.tables.suppliers.length)
    throw new Error('Исходный каталог пуст');

  const pathMap = (rows) => {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const byPath = new Map();
    for (const row of rows) {
      const parent = row.parent_id === null ? null : byId.get(row.parent_id);
      if (row.parent_id !== null && (!parent || parent.parent_id !== null))
        throw new Error('Ожидается дерево категорий из двух уровней');
      const path = JSON.stringify([parent?.title ?? null, row.title]);
      if (byPath.has(path)) throw new Error('Неоднозначное название категории');
      byPath.set(path, row);
    }
    return byPath;
  };
  const sourcePaths = pathMap(source.tables.categories);
  const targetPaths = pathMap(target.tables.categories);
  for (const path of targetPaths.keys()) {
    if (!sourcePaths.has(path)) throw new Error('В prod есть собственная категория');
  }
  const categoryIds = new Map(
    [...sourcePaths].map(([path, row]) => [row.id, targetPaths.get(path)?.id ?? row.id]),
  );
  if (new Set(categoryIds.values()).size !== categoryIds.size)
    throw new Error('Конфликт UUID категорий');
  const categoryId = (id) => {
    const mapped = categoryIds.get(id);
    if (!mapped) throw new Error('Ссылка на отсутствующую категорию');
    return mapped;
  };
  const tables = structuredClone(source.tables);
  tables.categories = tables.categories
    .map((row) => ({
      ...row,
      id: categoryId(row.id),
      parent_id: row.parent_id === null ? null : categoryId(row.parent_id),
    }))
    .sort((a, b) => Number(a.parent_id !== null) - Number(b.parent_id !== null));
  tables.products = tables.products.map((row) => ({
    ...row,
    category_id: categoryId(row.category_id),
  }));
  tables.supplier_categories = tables.supplier_categories.map((row) => ({
    ...row,
    category_id: categoryId(row.category_id),
  }));
  const tileKey = (row) => JSON.stringify([row.title, row.target_type, row.target_id]);
  const targetTiles = new Map(target.tables.tiles.map((row) => [tileKey(row), row]));
  if (targetTiles.size !== target.tables.tiles.length) throw new Error('Неоднозначная плитка prod');
  tables.tiles = tables.tiles.map((row) => {
    const mapped = { ...row, target_id: row.target_id === null ? null : categoryId(row.target_id) };
    const existing = targetTiles.get(tileKey(mapped));
    if (existing) {
      mapped.id = existing.id;
      targetTiles.delete(tileKey(mapped));
    }
    return mapped;
  });
  if (targetTiles.size) throw new Error('В prod есть собственная плитка');
  if (new Set(tables.tiles.map((row) => row.id)).size !== tables.tiles.length)
    throw new Error('Конфликт UUID плиток');
  return { format: 1, tables };
}

/** Защита от параллельной правки каталога; триггеры/FK/FTS и версия кэша остаются включены. */
export async function bootstrapCatalog(db, source, { apply = false } = {}) {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    if (apply) await db.query(`LOCK TABLE ${CATALOG_TABLES.join(',')} IN SHARE ROW EXCLUSIVE MODE`);
    const before = await exportCatalog(db);
    const prepared = prepareCatalogImport(source, before);
    const counts = Object.fromEntries(
      CATALOG_TABLES.map((table) => [table, prepared.tables[table].length]),
    );
    if (!apply) {
      await db.query('ROLLBACK');
      return { applied: false, counts };
    }
    // Настройки остаются prod; триггер bump_catalog_version увеличит только версию.
    const settings = (
      await db.query(
        "SELECT to_jsonb(s) - 'catalog_version' - 'updated_at' AS data FROM app_settings s",
      )
    ).rows;
    const protectedTables = (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> ALL($1::text[]) AND tablename <> 'app_settings' ORDER BY tablename",
        [CATALOG_TABLES],
      )
    ).rows.map((row) => row.tablename);
    const fingerprints = async () => {
      const result = {};
      for (const table of protectedTables) {
        if (!/^[a-z_]+$/.test(table)) throw new Error('Неожиданное имя таблицы');
        result[table] = (
          await db.query(
            `SELECT count(*)::int AS count, md5(coalesce(string_agg(to_jsonb(t)::text, '' ORDER BY to_jsonb(t)::text), '')) AS digest FROM "${table}" t`,
          )
        ).rows[0];
      }
      return result;
    };
    const protectedBefore = await fingerprints();
    // Порядок FK: корни → дети → поставщики → товары → фотографии/контакты/плитки.
    for (const table of [
      'categories',
      'suppliers',
      'supplier_categories',
      'supplier_contacts',
      'products',
      'product_images',
      'tiles',
    ]) {
      const columns = COLUMNS[table];
      const columnSql = columns.join(',');
      const upsert = ['categories', 'tiles'].includes(table)
        ? ` ON CONFLICT (id) DO UPDATE SET ${columns
            .filter((column) => !['id', 'created_at'].includes(column))
            .map((column) => `${column}=EXCLUDED.${column}`)
            .join(',')}`
        : '';
      // Корни записываем отдельной пачкой: self-FK не зависит от порядка SELECT.
      const batches =
        table === 'categories'
          ? [
              prepared.tables[table].filter((row) => row.parent_id === null),
              prepared.tables[table].filter((row) => row.parent_id !== null),
            ]
          : [prepared.tables[table]];
      for (const batch of batches) {
        if (batch.length)
          await db.query(
            `INSERT INTO ${table} (${columnSql}) SELECT ${columnSql} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)${upsert}`,
            [JSON.stringify(batch)],
          );
      }
    }
    await db.query('SET CONSTRAINTS ALL IMMEDIATE');
    const after = await exportCatalog(db);
    // UPDATE начальных строк меняет updated_at; остальное должно совпасть, включая bytea.
    const normalize = (rows) =>
      rows
        .map(({ updated_at: _updated, created_at: _created, ...row }) => row)
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    for (const table of CATALOG_TABLES) {
      if (
        JSON.stringify(normalize(after.tables[table])) !==
        JSON.stringify(normalize(prepared.tables[table]))
      )
        throw new Error(`Сверка ${table} не прошла`);
    }
    if (JSON.stringify(await fingerprints()) !== JSON.stringify(protectedBefore))
      throw new Error('Изменились данные вне каталога');
    const settingsAfter = (
      await db.query(
        "SELECT to_jsonb(s) - 'catalog_version' - 'updated_at' AS data FROM app_settings s",
      )
    ).rows;
    if (JSON.stringify(settingsAfter) !== JSON.stringify(settings))
      throw new Error('Изменились настройки prod');
    const version = (await db.query('SELECT catalog_version FROM app_settings')).rows[0]
      .catalog_version;
    await db.query(
      "INSERT INTO audit_log (actor_id, action, entity, diff) VALUES (NULL, 'catalog_bootstrap', 'catalog', $1::jsonb)",
      [JSON.stringify({ counts, protectedTablesVerified: protectedTables.length })],
    );
    await db.query('COMMIT');
    return {
      applied: true,
      counts,
      catalogVersion: version,
      protectedTablesVerified: protectedTables.length,
    };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}
