import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_ROLES,
  CATALOG_SOURCES,
  CONTACT_TYPES,
  DUPLICATE_POLICIES,
  FX_SOURCES,
  IMAGE_STATUSES,
  PRODUCT_STATUSES,
  TILE_TARGET_TYPES,
} from '../src/enums.ts';
import type { Database, FaqAnswerBlock, Products } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Схема этапа 1.1 (PLAN §9, §6.3): CHECK-и совпадают с src/enums.ts, триггеры дерева
// категорий, generated search_tsv и денормализация supplier_tsv, строки по умолчанию.

const CHECK_VIOLATION = { code: '23514' };
const FOREIGN_KEY_VIOLATION = { code: '23503' };
/** ON DELETE RESTRICT даёт restrict_violation, а не foreign_key_violation. */
const RESTRICT_VIOLATION = { code: '23001' };
const UNIQUE_VIOLATION = { code: '23505' };
const GENERATED_ALWAYS = { code: '428C9' };
const INSUFFICIENT_PRIVILEGE = { code: '42501' };

let testDb: TestDatabase;
let db: Database;

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(async () => {
  await sql`
    TRUNCATE categories, tiles, suppliers, products, faq_items, contact_reveals, users,
      admin_users, audit_log, fx_rates CASCADE
  `.execute(db);
});

async function insertCategory(values: { title?: string; parent_id?: string | null } = {}) {
  const row = await db
    .insertInto('categories')
    .values({ title: values.title ?? 'Женщинам', parent_id: values.parent_id ?? null })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertSupplier(name = 'Поставщик') {
  const row = await db
    .insertInto('suppliers')
    .values({ name })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Корневая категория с подкатегорией и поставщик — минимум для товара. */
async function catalogBase() {
  const root = await insertCategory({ title: 'Женщинам' });
  const sub = await insertCategory({ title: 'Платья', parent_id: root });
  const supplier = await insertSupplier('🔥 Модный Дом');
  return { root, sub, supplier };
}

// Тесты передают и недопустимые значения, поэтому вход не типизирован строго.
async function insertProduct(values: Record<string, unknown>) {
  return db
    .insertInto('products')
    .values({ title: 'Платье', price_rub: 150000, ...values } as Insertable<Products>)
    .returningAll()
    .executeTakeFirstOrThrow();
}

describe('CHECK-и принимают ровно значения src/enums.ts', () => {
  it('tiles.target_type', async () => {
    const category = await insertCategory();
    for (const target_type of TILE_TARGET_TYPES) {
      await db
        .insertInto('tiles')
        .values({
          title: target_type,
          target_type,
          target_id: target_type === 'category' ? category : null,
        })
        .execute();
    }
    await expect(
      db
        .insertInto('tiles')
        .values({ title: 'x', target_type: 'faq' as never })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('supplier_contacts.type', async () => {
    const supplier_id = await insertSupplier();
    for (const type of CONTACT_TYPES) {
      await db
        .insertInto('supplier_contacts')
        .values({ supplier_id, type, value: 'https://example.com' })
        .execute();
    }
    await expect(
      db
        .insertInto('supplier_contacts')
        .values({ supplier_id, type: 'email' as never, value: 'a@b.c' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('products.status и products.source, suppliers.source', async () => {
    const { sub, supplier } = await catalogBase();
    for (const status of PRODUCT_STATUSES) {
      await insertProduct({ supplier_id: supplier, category_id: sub, status });
    }
    for (const source of CATALOG_SOURCES) {
      await insertProduct({ supplier_id: supplier, category_id: sub, source });
      await db
        .insertInto('suppliers')
        .values({ name: `s-${source}`, source })
        .execute();
    }
    await expect(
      insertProduct({ supplier_id: supplier, category_id: sub, status: 'hidden' }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      insertProduct({ supplier_id: supplier, category_id: sub, source: 'api' }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('product_images.status, admin_users.role, app_settings.duplicate_policy, fx_rates.source', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    for (const status of IMAGE_STATUSES) {
      const ready = status === 'ready';
      await db
        .insertInto('product_images')
        .values({
          product_id: product.id,
          status,
          upload_key: 'uploads/a.jpg',
          ...(ready ? { s3_key: 'k', width: 10, height: 10, thumbhash: Buffer.from([1]) } : {}),
        })
        .execute();
    }
    await expect(
      db
        .insertInto('product_images')
        .values({ product_id: product.id, status: 'done' as never, upload_key: 'u' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);

    let n = 0;
    for (const role of ADMIN_ROLES) {
      await db
        .insertInto('admin_users')
        .values({
          email: `a${n++}@x.ru`,
          password_hash: '$argon2id$v=19$x',
          totp_secret: 'S',
          role,
        })
        .execute();
    }
    await expect(
      db
        .insertInto('admin_users')
        .values({
          email: 'root@x.ru',
          password_hash: '$argon2id$v=19$x',
          totp_secret: 'S',
          role: 'root' as never,
        })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);

    for (const duplicate_policy of DUPLICATE_POLICIES) {
      await db.updateTable('app_settings').set({ duplicate_policy }).execute();
    }
    await expect(
      db
        .updateTable('app_settings')
        .set({ duplicate_policy: 'ignore' as never })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await db.updateTable('app_settings').set({ duplicate_policy: 'refund' }).execute();

    for (const source of FX_SOURCES) {
      await db
        .insertInto('fx_rates')
        .values({ date: '2026-09-27', source, base: 'RUB', quote: 'KZT', rate: '5.24' })
        .execute();
    }
    await expect(
      db
        .insertInto('fx_rates')
        .values({ date: '2026-09-27', source: 'ecb' as never, base: 'RUB', quote: 'KZT', rate: 1 })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('дерево категорий: 2 уровня (триггеры)', () => {
  it('подкатегория подкатегории запрещена', async () => {
    const root = await insertCategory();
    const sub = await insertCategory({ parent_id: root });
    await expect(insertCategory({ parent_id: sub })).rejects.toMatchObject({
      ...CHECK_VIOLATION,
      constraint: 'categories_depth_check',
    });
  });

  it('категория с подкатегориями не становится подкатегорией', async () => {
    const a = await insertCategory({ title: 'A' });
    const b = await insertCategory({ title: 'B' });
    await insertCategory({ parent_id: b });
    await expect(
      db.updateTable('categories').set({ parent_id: a }).where('id', '=', b).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'categories_depth_check' });
  });

  it('parent_id = id запрещён', async () => {
    const a = await insertCategory();
    await expect(
      db.updateTable('categories').set({ parent_id: a }).where('id', '=', a).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('поставщик привязывается только к корневой категории [9315]', async () => {
    const { root, sub, supplier } = await catalogBase();
    await db
      .insertInto('supplier_categories')
      .values({ supplier_id: supplier, category_id: root })
      .execute();
    await expect(
      db
        .insertInto('supplier_categories')
        .values({ supplier_id: supplier, category_id: sub })
        .execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'supplier_categories_root_check' });
    // Корневая (без подкатегорий) с привязанными поставщиками не может стать подкатегорией.
    const leaf = await insertCategory({ title: 'Новый Год' });
    await db
      .insertInto('supplier_categories')
      .values({ supplier_id: supplier, category_id: leaf })
      .execute();
    await expect(
      db.updateTable('categories').set({ parent_id: root }).where('id', '=', leaf).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'supplier_categories_root_check' });
  });

  it('товар — только в подкатегории; подкатегория с товарами не становится корневой', async () => {
    const { root, sub, supplier } = await catalogBase();
    await expect(insertProduct({ supplier_id: supplier, category_id: root })).rejects.toMatchObject(
      {
        ...CHECK_VIOLATION,
        constraint: 'products_category_check',
      },
    );
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    await expect(
      db.updateTable('categories').set({ parent_id: null }).where('id', '=', sub).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'products_category_check' });
    await expect(
      db.updateTable('products').set({ category_id: root }).where('id', '=', product.id).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'products_category_check' });
  });

  it('категорию с товарами, подкатегориями или плиткой не удалить (RESTRICT)', async () => {
    const { root, sub, supplier } = await catalogBase();
    await insertProduct({ supplier_id: supplier, category_id: sub });
    await expect(db.deleteFrom('categories').where('id', '=', sub).execute()).rejects.toMatchObject(
      RESTRICT_VIOLATION,
    );
    await expect(
      db.deleteFrom('categories').where('id', '=', root).execute(),
    ).rejects.toMatchObject(RESTRICT_VIOLATION);
    const lonely = await insertCategory({ title: 'Новый Год' });
    await db
      .insertInto('tiles')
      .values({ title: 'Новый Год', target_type: 'category', target_id: lonely })
      .execute();
    await expect(
      db.deleteFrom('categories').where('id', '=', lonely).execute(),
    ).rejects.toMatchObject(RESTRICT_VIOLATION);
  });
});

describe('tiles', () => {
  it('плитка ведёт только на корневую категорию; категория с плиткой остаётся корневой', async () => {
    const { root, sub } = await catalogBase();
    await expect(
      db
        .insertInto('tiles')
        .values({ title: 'Платья', target_type: 'category', target_id: sub })
        .execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'tiles_target_root_check' });
    const tile = await db
      .insertInto('tiles')
      .values({ title: 'Женщинам', target_type: 'category', target_id: root })
      .returning('id')
      .executeTakeFirstOrThrow();
    await expect(
      db.updateTable('tiles').set({ target_id: sub }).where('id', '=', tile.id).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'tiles_target_root_check' });
    // Корневая без подкатегорий и поставщиков, но с плиткой — не переносится в подкатегории.
    const lonely = await insertCategory({ title: 'Новый Год' });
    await db
      .insertInto('tiles')
      .values({ title: 'Новый Год', target_type: 'category', target_id: lonely })
      .execute();
    await expect(
      db.updateTable('categories').set({ parent_id: root }).where('id', '=', lonely).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'tiles_target_root_check' });
    // Правка плитки без смены цели триггер не трогает; несуществующая цель — ошибка FK.
    await db.updateTable('tiles').set({ title: 'Женщинам!' }).where('id', '=', tile.id).execute();
    await expect(
      db
        .insertInto('tiles')
        .values({
          title: 'x',
          target_type: 'category',
          target_id: '00000000-0000-7000-8000-000000000000',
        })
        .execute(),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });

  it('target_id задан только для category', async () => {
    const category = await insertCategory();
    await expect(
      db.insertInto('tiles').values({ title: 'x', target_type: 'category' }).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db
        .insertInto('tiles')
        .values({ title: 'Акции', target_type: 'promo', target_id: category })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('suppliers', () => {
  it('имя с emoji хранится как есть, но только в NFC и не пустое', async () => {
    const id = await insertSupplier('🧸 Игрушки «Мир»');
    const row = await db
      .selectFrom('suppliers')
      .select('name')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row.name).toBe('🧸 Игрушки «Мир»');
    // «й» в NFD — «и» + комбинирующая кратка.
    await expect(insertSupplier('Мойдодыр'.normalize('NFD'))).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
    await expect(insertSupplier('   ')).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('аватар целиком или никак', async () => {
    await expect(
      db.insertInto('suppliers').values({ name: 'A', avatar_key: 'k' }).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    // Ключ и ThumbHash без размеров: `avatar_w > 0` при NULL — NULL, CHECK его пропускал
    // (миграция 20260928110000).
    await expect(
      db
        .insertInto('suppliers')
        .values({ name: 'A', avatar_key: 'k', avatar_thumbhash: Buffer.from([1, 2, 3]) })
        .execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'suppliers_avatar_check' });
    await db
      .insertInto('suppliers')
      .values({
        name: 'B',
        avatar_key: 'k',
        avatar_w: 47,
        avatar_h: 68,
        avatar_thumbhash: Buffer.from([1, 2, 3]),
      })
      .execute();
  });

  it('поставщика с товарами не удалить; контакты и привязки удаляются каскадом', async () => {
    const { root, sub, supplier } = await catalogBase();
    await db
      .insertInto('supplier_categories')
      .values({ supplier_id: supplier, category_id: root })
      .execute();
    await db
      .insertInto('supplier_contacts')
      .values({ supplier_id: supplier, type: 'telegram', value: 'https://t.me/shop' })
      .execute();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    await expect(
      db.deleteFrom('suppliers').where('id', '=', supplier).execute(),
    ).rejects.toMatchObject(RESTRICT_VIOLATION);

    await db.deleteFrom('products').where('id', '=', product.id).execute();
    await db.deleteFrom('suppliers').where('id', '=', supplier).execute();
    expect(await db.selectFrom('supplier_contacts').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('supplier_categories').selectAll().execute()).toEqual([]);
  });
});

describe('products', () => {
  it('цена в копейках: bigint → number, старая цена строго больше цены', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({
      supplier_id: supplier,
      category_id: sub,
      price_rub: 99900,
      old_price_rub: 150000,
    });
    expect(product.price_rub).toBe(99900);
    expect(product.old_price_rub).toBe(150000);
    await expect(
      insertProduct({
        supplier_id: supplier,
        category_id: sub,
        price_rub: 1000,
        old_price_rub: 1000,
      }),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'products_old_price_check' });
    await expect(
      insertProduct({ supplier_id: supplier, category_id: sub, price_rub: -1 }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('published_at ставится при первой публикации и не меняется потом', async () => {
    const { sub, supplier } = await catalogBase();
    const draft = await insertProduct({ supplier_id: supplier, category_id: sub });
    expect(draft.status).toBe('draft');
    expect(draft.published_at).toBeNull();

    const published = await db
      .updateTable('products')
      .set({ status: 'published' })
      .where('id', '=', draft.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(published.published_at).toBeInstanceOf(Date);

    const archived = await db
      .updateTable('products')
      .set({ status: 'archived' })
      .where('id', '=', draft.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    const again = await db
      .updateTable('products')
      .set({ status: 'published' })
      .where('id', '=', draft.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(archived.published_at).toEqual(published.published_at);
    expect(again.published_at).toEqual(published.published_at);

    const direct = await insertProduct({
      supplier_id: supplier,
      category_id: sub,
      status: 'published',
    });
    expect(direct.published_at).toBeInstanceOf(Date);
  });

  it('updated_at сдвигается при изменении', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    const updated = await db
      .updateTable('products')
      .set({ title: 'Новое платье' })
      .where('id', '=', product.id)
      .returning('updated_at')
      .executeTakeFirstOrThrow();
    expect(updated.updated_at.getTime()).toBeGreaterThan(product.updated_at.getTime());
  });

  it('search_tsv: title — A, description — B, emoji пропущены, «ё» = «е»', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({
      supplier_id: supplier,
      category_id: sub,
      title: '🔥 Ёлочные игрушки',
      description: 'Стеклянные шары ручной работы',
    });
    expect(product.search_tsv).toBe(
      "'елочн':1A 'игрушк':2A 'работ':6B 'ручн':5B 'стекля':3B 'шар':4B",
    );

    const found = await db
      .selectFrom('products')
      .select('id')
      .where(sql<boolean>`search_tsv @@ to_tsquery('ru', 'елк:* | елочн:*')`)
      .execute();
    expect(found.map((row) => row.id)).toEqual([product.id]);

    // Описание можно убрать: generated-колонка пересчитывается.
    const cleared = await db
      .updateTable('products')
      .set({ description: null })
      .where('id', '=', product.id)
      .returning('search_tsv')
      .executeTakeFirstOrThrow();
    expect(cleared.search_tsv).toBe("'елочн':1A 'игрушк':2A");
  });

  it('search_tsv и supplier_tsv нельзя записать напрямую через INSERT (generated)', async () => {
    const { sub, supplier } = await catalogBase();
    await expect(
      sql`
        INSERT INTO products (supplier_id, category_id, title, price_rub, search_tsv)
        VALUES (${supplier}, ${sub}, 'x', 1, 'x'::tsvector)
      `.execute(db),
    ).rejects.toMatchObject(GENERATED_ALWAYS);
    // supplier_tsv из INSERT перезаписывает триггер.
    const { rows } = await sql<{ supplier_tsv: string }>`
      INSERT INTO products (supplier_id, category_id, title, price_rub, supplier_tsv)
      VALUES (${supplier}, ${sub}, 'x', 1, 'подделка'::tsvector)
      RETURNING supplier_tsv
    `.execute(db);
    expect(rows[0]?.supplier_tsv).toBe("'дом':2C 'модн':1C");
  });

  it('supplier_tsv (вес C) следует за поставщиком: вставка, смена, переименование', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    expect(product.supplier_tsv).toBe("'дом':2C 'модн':1C");

    const other = await insertSupplier('Ёжик и Ко');
    const moved = await db
      .updateTable('products')
      .set({ supplier_id: other })
      .where('id', '=', product.id)
      .returning('supplier_tsv')
      .executeTakeFirstOrThrow();
    expect(moved.supplier_tsv).toBe("'ежик':1C 'ко':3C");

    await db
      .updateTable('suppliers')
      .set({ name: 'Лесная лавка 🌲' })
      .where('id', '=', other)
      .execute();
    const renamed = await db
      .selectFrom('products')
      .select('supplier_tsv')
      .where('id', '=', product.id)
      .executeTakeFirstOrThrow();
    expect(renamed.supplier_tsv).toBe("'лавк':2C 'лесн':1C");
  });

  it('несуществующий поставщик — ошибка FK, а не NOT NULL', async () => {
    const { sub } = await catalogBase();
    await expect(
      insertProduct({ supplier_id: '01926f3e-8c2a-7b3e-9f4a-1234567890ab', category_id: sub }),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });

  it('фолбэк pg_trgm: word_similarity по lower(title)', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({
      supplier_id: supplier,
      category_id: sub,
      title: 'Рубашка оверсайз',
    });
    const found = await db
      .selectFrom('products')
      .select('id')
      .where(sql<boolean>`${'рубашк'} <% lower(title)`)
      .execute();
    expect(found.map((row) => row.id)).toEqual([product.id]);
  });
});

describe('product_images', () => {
  it('ready — только с s3_key, размерами и ThumbHash; удаляются вместе с товаром', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    await expect(
      db
        .insertInto('product_images')
        .values({ product_id: product.id, status: 'ready', upload_key: 'uploads/x' })
        .execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'product_images_ready_check' });
    // ready с ключом и ThumbHash, но без размеров (NULL в CHECK — не «да», 20260928110000).
    await expect(
      db
        .insertInto('product_images')
        .values({
          product_id: product.id,
          status: 'ready',
          s3_key: 'b'.repeat(64),
          thumbhash: Buffer.from([0x1f, 0x08]),
        })
        .execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'product_images_ready_check' });
    await expect(
      db.insertInto('product_images').values({ product_id: product.id }).execute(),
    ).rejects.toMatchObject({ ...CHECK_VIOLATION, constraint: 'product_images_source_check' });

    const image = await db
      .insertInto('product_images')
      .values({ product_id: product.id, upload_key: 'uploads/x' })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(image.status).toBe('pending');
    const ready = await db
      .updateTable('product_images')
      .set({
        status: 'ready',
        s3_key: 'a'.repeat(64),
        width: 1200,
        height: 1600,
        thumbhash: Buffer.from([0x1f, 0x08]),
        upload_key: null,
      })
      .where('id', '=', image.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(ready.thumbhash).toEqual(Buffer.from([0x1f, 0x08]));

    await db.deleteFrom('products').where('id', '=', product.id).execute();
    expect(await db.selectFrom('product_images').select('id').execute()).toEqual([]);
  });
});

describe('избранное и журнал контактов', () => {
  it('PK (user_id, target_id); каскад при удалении пользователя и товара', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    const user = await db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('favorite_products')
      .values({ user_id: user.id, target_id: product.id })
      .execute();
    await expect(
      db
        .insertInto('favorite_products')
        .values({ user_id: user.id, target_id: product.id })
        .execute(),
    ).rejects.toMatchObject(UNIQUE_VIOLATION);
    await db
      .insertInto('favorite_suppliers')
      .values({ user_id: user.id, target_id: supplier })
      .execute();
    await db
      .insertInto('contact_reveals')
      .values({ user_id: user.id, supplier_id: supplier })
      .execute();

    await db.deleteFrom('products').where('id', '=', product.id).execute();
    expect(await db.selectFrom('favorite_products').selectAll().execute()).toEqual([]);

    await db.deleteFrom('users').where('id', '=', user.id).execute();
    expect(await db.selectFrom('favorite_suppliers').selectAll().execute()).toEqual([]);
    expect(await db.selectFrom('contact_reveals').selectAll().execute()).toEqual([]);
  });
});

describe('faq_items', () => {
  it('answer_blocks — jsonb-массив, пишется строкой JSON', async () => {
    const blocks: FaqAnswerBlock[] = [
      { type: 'paragraph', text: '{BRAND} — это каталог поставщиков, а не интернет-магазин.' },
      { type: 'bullets', items: ['Откройте пост поставщика.', 'Перейдите по ссылке в посте.'] },
    ];
    const row = await db
      .insertInto('faq_items')
      .values({ question: 'Как оформить заказ?', answer_blocks: JSON.stringify(blocks) })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(row.answer_blocks).toEqual(blocks);
    await expect(
      db
        .insertInto('faq_items')
        .values({ question: 'x', answer_blocks: JSON.stringify({ type: 'paragraph' }) })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('строки по умолчанию: тариф и настройки', () => {
  it('тариф §8.1: 499 ₽ (49900 коп.), 299 ⭐, триал 30 дней, период 30 дней', async () => {
    const plans = await db.selectFrom('plans').selectAll().execute();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      // Строку вставляет 20260927100100, бренд подставляет 20260929100000_brand_tema.
      title: 'Подписка Корзина',
      period_label: '/мес',
      price_rub: 49900,
      price_xtr: 299,
      trial_days: 30,
      period_days: 30,
      is_active: true,
    });
  });

  it('действующий тариф — только один', async () => {
    const values = {
      title: 'Другой',
      period_label: '/мес',
      price_rub: 59000,
      price_xtr: 350,
      trial_days: 0,
      period_days: 30,
    };
    await expect(db.insertInto('plans').values(values).execute()).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    const inactive = await db
      .insertInto('plans')
      .values({ ...values, is_active: false })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db.deleteFrom('plans').where('id', '=', inactive.id).execute();
  });

  it('app_settings: одна строка со значениями §8.2, §8.5, §6.4, §10', async () => {
    const rows = await db.selectFrom('app_settings').selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: true,
      // Флаги оплаты выключены до решения админа (§8.2, §20).
      yookassa_enabled_in_bot: false,
      yookassa_enabled_in_miniapp: false,
      stars_enabled: false,
      kzt_markup_percent: '0.00',
      duplicate_policy: 'refund',
      rate_limit_per_min: 120,
      search_rate_limit_per_min: 30,
      faq_delay_s: 660,
    });
    // Начальная версия — 1; предыдущие тесты файла её уже подняли (см. «версия каталога»).
    expect(rows[0]?.catalog_version).toBeGreaterThanOrEqual(1);
    await expect(sql`INSERT INTO app_settings DEFAULT VALUES`.execute(db)).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    await expect(
      sql`INSERT INTO app_settings (id) VALUES (false)`.execute(db),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db.updateTable('app_settings').set({ kzt_markup_percent: -1 }).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('fx_rates', () => {
  it('numeric читается строкой; одна запись на (base, quote, date, source)', async () => {
    const row = await db
      .insertInto('fx_rates')
      .values({ date: '2026-09-27', source: 'cbr', base: 'RUB', quote: 'KZT', rate: '5.2437' })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ date: '2026-09-27', rate: '5.2437' });
    await expect(
      db
        .insertInto('fx_rates')
        .values({ date: '2026-09-27', source: 'cbr', base: 'RUB', quote: 'KZT', rate: '5.3' })
        .execute(),
    ).rejects.toMatchObject(UNIQUE_VIOLATION);
    await expect(
      db
        .insertInto('fx_rates')
        .values({ date: '2026-09-28', source: 'cbr', base: 'rub', quote: 'KZT', rate: '5.3' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db
        .insertInto('fx_rates')
        .values({ date: '2026-09-28', source: 'cbr', base: 'RUB', quote: 'KZT', rate: 0 })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('admin_users и audit_log', () => {
  const admin = {
    email: 'admin@example.ru',
    password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    totp_secret: 'JBSWY3DPEHPK3PXP',
    role: 'admin' as const,
  };

  it('email в нижнем регистре и уникален, пароль — PHC argon2', async () => {
    await db.insertInto('admin_users').values(admin).execute();
    await expect(db.insertInto('admin_users').values(admin).execute()).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
    await expect(
      db
        .insertInto('admin_users')
        .values({ ...admin, email: 'Boss@Example.ru' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db
        .insertInto('admin_users')
        .values({ ...admin, email: 'm@example.ru', password_hash: 'plain' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('audit_log: только добавление, автор не удаляется из-под записи', async () => {
    const actor = await db
      .insertInto('admin_users')
      .values(admin)
      .returning('id')
      .executeTakeFirstOrThrow();
    const entry = await db
      .insertInto('audit_log')
      .values({
        actor_id: actor.id,
        action: 'update',
        entity: 'products',
        entity_id: 'x',
        diff: JSON.stringify({ price_rub: [100, 200] }),
        ip: '203.0.113.7',
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(entry.diff).toEqual({ price_rub: [100, 200] });
    expect(entry.ip).toBe('203.0.113.7');

    await expect(
      db.updateTable('audit_log').set({ action: 'delete' }).where('id', '=', entry.id).execute(),
    ).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(
      db.deleteFrom('audit_log').where('id', '=', entry.id).execute(),
    ).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(
      db.deleteFrom('admin_users').where('id', '=', actor.id).execute(),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });
});

describe('версия каталога (§6.4): триггер bump_catalog_version', () => {
  async function version(): Promise<number> {
    const row = await db
      .selectFrom('app_settings')
      .select('catalog_version')
      .executeTakeFirstOrThrow();
    return row.catalog_version;
  }

  it('любая правка каталога поднимает версию один раз на транзакцию', async () => {
    const before = await version();
    const { sub, supplier } = await catalogBase(); // 3 INSERT — 3 транзакции
    expect(await version()).toBe(before + 3);

    const mid = await version();
    await db.transaction().execute(async (trx) => {
      for (let i = 0; i < 5; i += 1) {
        await trx
          .insertInto('products')
          .values({ supplier_id: supplier, category_id: sub, title: `Товар ${i}`, price_rub: 100 })
          .execute();
      }
      await trx.updateTable('suppliers').set({ name: 'Переименован' }).execute();
      await trx.insertInto('faq_items').values({ question: 'Вопрос?' }).execute();
      // Внутри транзакции версия ещё старая: триггер отложен до COMMIT.
      const inside = await trx
        .selectFrom('app_settings')
        .select('catalog_version')
        .executeTakeFirstOrThrow();
      expect(inside.catalog_version).toBe(mid);
    });
    expect(await version()).toBe(mid + 1);

    const afterTx = await version();
    await db.deleteFrom('faq_items').execute();
    await db.updateTable('tiles').set({ title: 'x' }).execute(); // 0 строк — версия та же
    expect(await version()).toBe(afterTx + 1);
  });

  it('откат транзакции версию не меняет; избранное и журнал контактов — не каталог', async () => {
    const { sub, supplier } = await catalogBase();
    const product = await insertProduct({ supplier_id: supplier, category_id: sub });
    const user = await db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    const before = await version();

    await expect(
      db.transaction().execute(async (trx) => {
        await trx.updateTable('products').set({ title: 'Новое' }).execute();
        throw new Error('откат');
      }),
    ).rejects.toThrow('откат');
    await db
      .insertInto('favorite_products')
      .values({ user_id: user.id, target_id: product.id })
      .execute();
    await db
      .insertInto('favorite_suppliers')
      .values({ user_id: user.id, target_id: supplier })
      .execute();
    await db
      .insertInto('contact_reveals')
      .values({ user_id: user.id, supplier_id: supplier })
      .execute();
    expect(await version()).toBe(before);
  });

  it('ожидаемая загрузка картинки (*_upload_key) версию не поднимает, но меняет updated_at', async () => {
    const category = await insertCategory({ title: 'С картинкой' });
    const supplier = await insertSupplier('С аватаром');
    const tile = await db
      .insertInto('tiles')
      .values({ title: 'Плитка', target_type: 'promo' })
      .returning(['id', 'updated_at'])
      .executeTakeFirstOrThrow();
    const stamp = await db
      .selectFrom('categories')
      .select('updated_at')
      .where('id', '=', category)
      .executeTakeFirstOrThrow();
    const before = await version();

    // Привязка загрузки и её сброс (ошибка обработки) — служебные поля, не публичный каталог.
    await db
      .updateTable('categories')
      .set({ image_upload_key: 'uploads/a.png' })
      .where('id', '=', category)
      .execute();
    await db
      .updateTable('suppliers')
      .set({ avatar_upload_key: 'uploads/b.png' })
      .where('id', '=', supplier)
      .execute();
    await db
      .updateTable('tiles')
      .set({ image_upload_key: 'uploads/c.png' })
      .where('id', '=', tile.id)
      .execute();
    await db
      .updateTable('tiles')
      .set({ image_upload_key: null })
      .where('id', '=', tile.id)
      .execute();
    expect(await version()).toBe(before);
    const touched = await db
      .selectFrom('categories')
      .select('updated_at')
      .where('id', '=', category)
      .executeTakeFirstOrThrow();
    expect(touched.updated_at.getTime()).toBeGreaterThan(stamp.updated_at.getTime());

    // Запись результата (worker) — видимая правка: версия +1 на транзакцию.
    await db
      .updateTable('categories')
      .set({ image_key: 'images/x.webp', image_upload_key: null })
      .where('id', '=', category)
      .execute();
    expect(await version()).toBe(before + 1);
    await db
      .updateTable('suppliers')
      .set({ name: 'Новое имя' })
      .where('id', '=', supplier)
      .execute();
    expect(await version()).toBe(before + 2);
    await db.deleteFrom('tiles').where('id', '=', tile.id).execute();
    expect(await version()).toBe(before + 3);
  });

  it('updated_at настроек меняется от правки настроек, но не от версии каталога', async () => {
    const stamp = new Date('2026-01-01T00:00:00Z');
    // Ставим «старый» updated_at в обход триггера (параметры — только по одному запросу).
    await db.transaction().execute(async (trx) => {
      await sql`ALTER TABLE app_settings DISABLE TRIGGER app_settings_set_updated_at`.execute(trx);
      await sql`UPDATE app_settings SET updated_at = ${stamp}`.execute(trx);
      await sql`ALTER TABLE app_settings ENABLE TRIGGER app_settings_set_updated_at`.execute(trx);
    });
    await insertCategory({ title: 'Для версии' });
    const bumped = await db
      .selectFrom('app_settings')
      .select('updated_at')
      .executeTakeFirstOrThrow();
    expect(bumped.updated_at).toEqual(stamp);

    await db.updateTable('app_settings').set({ faq_delay_s: 600 }).execute();
    const edited = await db
      .selectFrom('app_settings')
      .select('updated_at')
      .executeTakeFirstOrThrow();
    expect(edited.updated_at.getTime()).toBeGreaterThan(stamp.getTime());
    await db.updateTable('app_settings').set({ faq_delay_s: 660 }).execute();
  });
});
