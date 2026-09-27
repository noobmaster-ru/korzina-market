import type { ImagesProcessJob } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CatalogWriter, createCatalogWriter } from '../src/catalog/writer.ts';
import { CatalogWriteError } from '../src/catalog/writer-errors.ts';
import {
  type CatalogJobs,
  type PgBossSender,
  pgBossCatalogJobs,
} from '../src/catalog/writer-jobs.ts';
import type { CatalogActor } from '../src/catalog/writer-support.ts';

// CatalogWriter (PLAN §9 «Задел под импорт») на настоящем PostgreSQL: валидация, нормализация,
// журнал, версия кэша (§6.4) и постановка images.process в ТОЙ ЖЕ транзакции (§3, §10).
//
// pg-boss в apps/api не установлен, поэтому очередь здесь — PgBossSender-заглушка, которая
// пишет «задачу» тем же исполнителем SQL, что получает pg-boss (`options.db`), в таблицу
// test_jobs: так проверяется, что задача живёт и умирает вместе с транзакцией. С настоящим
// pg-boss связку проверяет apps/worker/test/images-e2e.test.ts.

let testDb: TestDatabase;
let writer: CatalogWriter;
let actor: CatalogActor;
const system: CatalogActor = { adminId: null };

/** Сколько раз заглушка pg-boss была вызвана с исполнителем не из транзакции. */
const fakeBoss: PgBossSender & { calls: number } = {
  calls: 0,
  async send(name, data, options) {
    this.calls++;
    const { rows } = await options.db.executeSql(
      'INSERT INTO test_jobs (name, data) VALUES ($1, $2::jsonb) RETURNING id::text',
      [name, JSON.stringify(data)],
    );
    return (rows[0] as { id: string }).id;
  },
};

beforeAll(async () => {
  testDb = await createTestDatabase();
  await sql`CREATE TABLE test_jobs (id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL)`.execute(
    testDb.db,
  );
  const admin = await testDb.db
    .insertInto('admin_users')
    .values({
      email: 'moderator@example.ru',
      password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      totp_secret: 'JBSWY3DPEHPK3PXP',
      role: 'moderator',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  actor = { adminId: admin.id, ip: '203.0.113.7' };
  writer = createCatalogWriter({ db: testDb.db, jobs: pgBossCatalogJobs(fakeBoss) });
});

afterAll(async () => {
  await testDb?.destroy();
});

async function catalogVersion(): Promise<number> {
  const row = await testDb.db
    .selectFrom('app_settings')
    .select('catalog_version')
    .executeTakeFirstOrThrow();
  return row.catalog_version;
}

/** Ожидаемая загрузка картинки (`*_upload_key`), которую запишет worker. */
async function pendingUpload(
  table: 'suppliers' | 'categories' | 'tiles',
  id: string,
): Promise<string | null> {
  const column = table === 'suppliers' ? 'avatar_upload_key' : 'image_upload_key';
  const { rows } = await sql<{ pending: string | null }>`
    SELECT ${sql.ref(column)} AS pending FROM ${sql.table(table)} WHERE id = ${id}
  `.execute(testDb.db);
  return rows[0]?.pending ?? null;
}

async function jobs(): Promise<ImagesProcessJob[]> {
  const { rows } = await sql<{
    data: ImagesProcessJob;
  }>`SELECT data FROM test_jobs ORDER BY id`.execute(testDb.db);
  return rows.map((row) => row.data);
}

async function auditFor(entityId: string) {
  return testDb.db
    .selectFrom('audit_log')
    .selectAll()
    .where('entity_id', '=', entityId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

/** Ошибка writer: код и поля формы. */
async function writeError(promise: Promise<unknown>): Promise<CatalogWriteError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CatalogWriteError);
  return error as CatalogWriteError;
}

let seq = 0;
async function tree() {
  seq++;
  const root = await writer.createCategory(actor, { title: `Корень ${seq}` });
  const sub = await writer.createCategory(actor, {
    title: `Подкатегория ${seq}`,
    parent_id: root.id,
  });
  const { supplier } = await writer.createSupplier(actor, {
    name: `Поставщик ${seq}`,
    category_ids: [root.id],
  });
  return { root, sub, supplier };
}

describe('категории: дерево в 2 уровня', () => {
  it('создание: порядок в конец набора, NFC названия, журнал с автором и IP', async () => {
    const a = await writer.createCategory(actor, { title: '  Одежда  ' });
    const b = await writer.createCategory(actor, { title: 'Обувь' });
    expect(a.title).toBe('Одежда');
    expect(b.sort_order).toBe(a.sort_order + 1);
    const [entry] = await auditFor(a.id);
    expect(entry).toMatchObject({
      action: 'create',
      entity: 'categories',
      actor_id: actor.adminId,
      ip: '203.0.113.7',
    });
    expect(entry?.diff).toMatchObject({ title: [null, 'Одежда'], parent_id: [null, null] });
  });

  it('подкатегория подкатегории — 400 с полем parent_id', async () => {
    const { sub } = await tree();
    const error = await writeError(writer.createCategory(actor, { title: 'X', parent_id: sub.id }));
    expect(error.statusCode).toBe(400);
    expect(error.fields).toEqual({ parent_id: 'родитель должен быть корневой категорией' });
  });

  it('категорию с поставщиками нельзя сделать подкатегорией (триггер → поле parent_id)', async () => {
    const { root } = await tree();
    const other = await writer.createCategory(actor, { title: 'Другой корень' });
    const error = await writeError(writer.updateCategory(actor, root.id, { parent_id: other.id }));
    expect(error.statusCode).toBe(400);
    expect(Object.keys(error.fields ?? {})).toEqual(['parent_id']);
  });

  it('корневую категорию, на которую ведёт плитка, нельзя сделать подкатегорией', async () => {
    const lonely = await writer.createCategory(actor, { title: 'Новый Год' });
    const other = await writer.createCategory(actor, { title: 'Праздники' });
    const tile = await writer.createTile(actor, {
      title: 'Новый Год',
      target_type: 'category',
      target_id: lonely.id,
    });
    const error = await writeError(
      writer.updateCategory(actor, lonely.id, { parent_id: other.id }),
    );
    expect(error.statusCode).toBe(400);
    expect(Object.keys(error.fields ?? {})).toEqual(['parent_id']);
    // Ни правки, ни журнала: категория осталась корневой.
    const row = await testDb.db
      .selectFrom('categories')
      .select('parent_id')
      .where('id', '=', lonely.id)
      .executeTakeFirstOrThrow();
    expect(row.parent_id).toBeNull();
    // Без плитки — можно.
    await writer.deleteTile(actor, tile.id);
    const moved = await writer.updateCategory(actor, lonely.id, { parent_id: other.id });
    expect(moved.parent_id).toBe(other.id);
  });

  it('удаление: с подкатегориями — 409, пустую — можно', async () => {
    const { root, sub } = await tree();
    const error = await writeError(writer.deleteCategory(actor, root.id));
    expect(error.statusCode).toBe(409);
    expect(error.message).toMatch(/подкатегорий: 1/);
    // Причины — в полях: админка дописывает их к своей подсказке (apps/admin delete-error.ts).
    expect(error.fields).toEqual({ children: 'подкатегорий: 1' });
    await writer.deleteCategory(actor, sub.id);
    expect(await auditFor(sub.id)).toHaveLength(2);
  });

  it('порядок внутри родителя: нужны все id набора', async () => {
    const root = await writer.createCategory(actor, { title: 'Порядок' });
    const kids = [];
    for (const title of ['A', 'B', 'C']) {
      kids.push(await writer.createCategory(actor, { title, parent_id: root.id }));
    }
    const [a, b, c] = kids.map((k) => k.id) as [string, string, string];
    const partial = await writeError(
      writer.reorderCategories(actor, { parent_id: root.id, ids: [c, a] }),
    );
    expect(partial.fields?.ids).toMatch(/ожидается 3/);

    await writer.reorderCategories(actor, { parent_id: root.id, ids: [c, a, b] });
    const rows = await testDb.db
      .selectFrom('categories')
      .select(['id', 'sort_order'])
      .where('parent_id', '=', root.id)
      .orderBy('sort_order')
      .execute();
    expect(rows.map((r) => r.id)).toEqual([c, a, b]);
    expect(rows.map((r) => r.sort_order)).toEqual([0, 1, 2]);
  });
});

describe('плитки', () => {
  it('цель — только корневая категория; promo без target_id', async () => {
    const { root, sub } = await tree();
    const error = await writeError(
      writer.createTile(actor, { title: 'Плитка', target_type: 'category', target_id: sub.id }),
    );
    expect(error.fields).toHaveProperty('target_id');
    const tile = await writer.createTile(actor, {
      title: 'Плитка',
      target_type: 'category',
      target_id: root.id,
    });
    const promo = await writer.updateTile(actor, tile.id, {
      target_type: 'promo',
      target_id: null,
    });
    expect(promo).toMatchObject({ target_type: 'promo', target_id: null });
    // Только target_type без target_id: пара станет несогласованной.
    const bad = await writeError(writer.updateTile(actor, tile.id, { target_type: 'category' }));
    expect(bad.fields).toHaveProperty('target_id');
  });

  it('порядок части набора: переданные меняются местами, остальные на месте', async () => {
    await testDb.db.deleteFrom('tiles').execute();
    const tiles = [];
    for (const title of ['1', '2', '3', '4']) {
      tiles.push(await writer.createTile(actor, { title, target_type: 'promo' }));
    }
    const [t1, t2, t3, t4] = tiles.map((t) => t.id) as [string, string, string, string];
    await writer.reorderTiles(actor, [t4, t2]);
    const rows = await testDb.db.selectFrom('tiles').select('id').orderBy('sort_order').execute();
    expect(rows.map((r) => r.id)).toEqual([t1, t4, t3, t2]);
  });

  it('картинки плитки и категории: новая загрузка заменяет ожидаемую, удаление её снимает', async () => {
    const { root } = await tree();
    const tile = await writer.createTile(actor, { title: 'С картинкой', target_type: 'promo' });
    const version = await catalogVersion();
    const before = (await jobs()).length;
    await writer.setTileImage(actor, tile.id, 'uploads/tile-a.png');
    await writer.setTileImage(actor, tile.id, 'uploads/tile-b.png');
    await writer.setCategoryImage(actor, root.id, 'uploads/cat.png');
    expect((await jobs()).slice(before)).toEqual([
      { target: 'tile_image', tile_id: tile.id, upload_key: 'uploads/tile-a.png' },
      { target: 'tile_image', tile_id: tile.id, upload_key: 'uploads/tile-b.png' },
      { target: 'category_image', category_id: root.id, upload_key: 'uploads/cat.png' },
    ]);
    // Worker запишет только последнюю загрузку: задача tile-a станет «skipped».
    expect(await pendingUpload('tiles', tile.id)).toBe('uploads/tile-b.png');
    expect(await pendingUpload('categories', root.id)).toBe('uploads/cat.png');
    expect(await catalogVersion()).toBe(version);

    // Картинки ещё нет, а удаление уже снимает ожидание.
    expect(await writer.removeTileImage(actor, tile.id)).toMatchObject({
      image_key: null,
      image_upload_key: null,
    });
    expect((await auditFor(tile.id)).at(-1)).toMatchObject({
      action: 'image_remove',
      diff: { upload_key: ['uploads/tile-b.png', null] },
    });
    await testDb.db
      .updateTable('categories')
      .set({ image_key: 'images/c.webp' })
      .where('id', '=', root.id)
      .execute();
    expect(await writer.removeCategoryImage(actor, root.id)).toMatchObject({
      image_key: null,
      image_upload_key: null,
    });
    expect((await auditFor(root.id)).at(-1)?.diff).toEqual({
      image_key: ['images/c.webp', null],
      upload_key: ['uploads/cat.png', null],
    });
  });
});

describe('поставщики', () => {
  it('контакт в имени (видно без доступа, §19 п. 17) — предупреждение, запись не блокируется', async () => {
    const created = await writer.createSupplier(actor, { name: 'Оптом 🔥 @optom_shop' });
    expect(created.contact_warnings).toEqual([
      { field: 'name', kind: 'username', match: '@optom_shop' },
    ]);
    const updated = await writer.updateSupplier(actor, created.supplier.id, {
      name: 'Садовод +7 999 123-45-67',
    });
    expect(updated.supplier.name).toBe('Садовод +7 999 123-45-67');
    expect(updated.contact_warnings).toEqual([
      expect.objectContaining({ field: 'name', kind: 'phone' }),
    ]);
    const clean = await writer.updateSupplier(actor, created.supplier.id, { name: 'Садовод' });
    expect(clean.contact_warnings).toEqual([]);
  });

  it('имя в NFC с emoji, контакты нормализуются в ссылки, категории — корневые', async () => {
    const { root } = await tree();
    const decomposed = 'Магазин Йогурт 🍓'.normalize('NFD');
    const { supplier, contacts, category_ids } = await writer.createSupplier(actor, {
      name: decomposed,
      description: '   ',
      category_ids: [root.id, root.id],
      contacts: [
        { type: 'telegram', value: '@shop_name' },
        { type: 'whatsapp', value: '8 (999) 123-45-67' },
      ],
    });
    expect(supplier.name).toBe('Магазин Йогурт 🍓'.normalize('NFC'));
    expect(supplier.name).not.toBe(decomposed);
    expect(supplier.description).toBeNull();
    expect(category_ids).toEqual([root.id]);
    expect(contacts.map(({ type, value, sort_order }) => ({ type, value, sort_order }))).toEqual([
      { type: 'telegram', value: 'https://t.me/shop_name', sort_order: 0 },
      { type: 'whatsapp', value: 'https://wa.me/79991234567', sort_order: 1 },
    ]);
  });

  it('неверный контакт и подкатегория — 400 с полями, ничего не записано', async () => {
    const { sub } = await tree();
    const before = await testDb.db
      .selectFrom('suppliers')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    const contactError = await writeError(
      writer.createSupplier(actor, {
        name: 'Ошибка',
        contacts: [
          { type: 'telegram', value: '@good_name' },
          { type: 'vk', value: 'https://example.com/x' },
        ],
      }),
    );
    expect(contactError.fields).toEqual({
      'contacts.1.value': 'неверный формат для этого типа контакта',
    });
    const categoryError = await writeError(
      writer.createSupplier(actor, { name: 'Ошибка', category_ids: [sub.id] }),
    );
    expect(categoryError.fields?.category_ids).toMatch(/только корневые/);
    const after = await testDb.db
      .selectFrom('suppliers')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    expect(after.n).toBe(before.n);
  });

  it('правка заменяет наборы; правка без изменений — ни журнала, ни новой версии', async () => {
    const { root, supplier } = await tree();
    const other = await writer.createCategory(actor, { title: 'Ещё корень' });
    const updated = await writer.updateSupplier(actor, supplier.id, {
      category_ids: [other.id, root.id],
      contacts: [{ type: 'website', value: 'shop.example.ru' }],
    });
    expect(updated.category_ids).toEqual([other.id, root.id].sort());
    expect(updated.contacts.map((c) => c.value)).toEqual(['https://shop.example.ru']);
    const log = await auditFor(supplier.id);
    expect(log.at(-1)?.diff).toMatchObject({
      contacts: [[], [{ type: 'website', value: 'https://shop.example.ru' }]],
    });

    const version = await catalogVersion();
    const same = await writer.updateSupplier(actor, supplier.id, {
      name: supplier.name,
      category_ids: [root.id, other.id],
      contacts: [{ type: 'website', value: 'https://shop.example.ru' }],
    });
    expect(same.supplier.updated_at).toEqual(updated.supplier.updated_at);
    expect(await catalogVersion()).toBe(version);
    expect(await auditFor(supplier.id)).toHaveLength(log.length);
  });

  it('удаление поставщика с товарами — 409; без товаров — можно', async () => {
    const { sub, supplier } = await tree();
    await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Товар',
      price_rub: 100_00,
    });
    const busy = await writeError(writer.deleteSupplier(actor, supplier.id));
    expect(busy.statusCode).toBe(409);
    expect(busy.fields).toEqual({ products: 'товаров: 1' });
    const { supplier: empty } = await writer.createSupplier(actor, { name: 'Пустой' });
    await writer.deleteSupplier(actor, empty.id);
    expect(
      await testDb.db.selectFrom('suppliers').where('id', '=', empty.id).selectAll().execute(),
    ).toEqual([]);
  });

  it('аватар: ожидаемая загрузка и задача images.process в транзакции, каталог не меняется', async () => {
    const { supplier } = await tree();
    const version = await catalogVersion();
    const before = (await jobs()).length;
    await writer.setSupplierAvatar(actor, supplier.id, 'uploads/0192-avatar.png');
    expect((await jobs()).slice(before)).toEqual([
      {
        target: 'supplier_avatar',
        supplier_id: supplier.id,
        upload_key: 'uploads/0192-avatar.png',
      },
    ]);
    // Ожидаемая загрузка — служебное поле: версия кэша каталога та же (миграция 20260927100300).
    expect(await pendingUpload('suppliers', supplier.id)).toBe('uploads/0192-avatar.png');
    expect(await catalogVersion()).toBe(version);

    const error = await writeError(writer.setSupplierAvatar(actor, supplier.id, '../etc/passwd'));
    expect(error.fields).toHaveProperty('upload_key');
  });

  it('удаление аватара снимает и ожидаемую загрузку, даже если аватара ещё нет', async () => {
    const { supplier } = await tree();
    await writer.setSupplierAvatar(actor, supplier.id, 'uploads/first.png');
    const removed = await writer.removeSupplierAvatar(actor, supplier.id);
    expect(removed.supplier).toMatchObject({ avatar_key: null, avatar_upload_key: null });
    const log = await auditFor(supplier.id);
    expect(log.at(-1)).toMatchObject({
      action: 'image_remove',
      diff: { upload_key: ['uploads/first.png', null] },
    });

    // Готовый аватар и новая загрузка в обработке — обнуляется всё.
    await testDb.db
      .updateTable('suppliers')
      .set({
        avatar_key: 'images/a.webp',
        avatar_w: 10,
        avatar_h: 20,
        avatar_thumbhash: Buffer.from([1, 2, 3]),
      })
      .where('id', '=', supplier.id)
      .execute();
    await writer.setSupplierAvatar(actor, supplier.id, 'uploads/second.png');
    const cleared = await writer.removeSupplierAvatar(actor, supplier.id);
    expect(cleared.supplier).toMatchObject({
      avatar_key: null,
      avatar_w: null,
      avatar_h: null,
      avatar_thumbhash: null,
      avatar_upload_key: null,
    });
    expect((await auditFor(supplier.id)).at(-1)?.diff).toEqual({
      avatar_key: ['images/a.webp', null],
      upload_key: ['uploads/second.png', null],
    });

    // Удалять нечего — ни записи, ни журнала.
    const entries = (await auditFor(supplier.id)).length;
    await writer.removeSupplierAvatar(actor, supplier.id);
    expect(await auditFor(supplier.id)).toHaveLength(entries);
  });

  it('порядок поставщиков: при равных sort_order — как в выдаче (по имени)', async () => {
    await testDb.db.updateTable('suppliers').set({ sort_order: 0 }).execute();
    const all = await testDb.db
      .selectFrom('suppliers')
      .select('id')
      .orderBy('sort_order')
      .orderBy('name')
      .orderBy('id')
      .execute();
    const ids = all.map((s) => s.id);
    const first = ids[0] as string;
    const last = ids.at(-1) as string;
    await writer.reorderSuppliers(actor, [last, first]);
    const after = await testDb.db
      .selectFrom('suppliers')
      .select('id')
      .orderBy('sort_order')
      .execute();
    expect(after.map((s) => s.id)).toEqual([last, ...ids.slice(1, -1), first]);
  });
});

describe('товары', () => {
  it('контакты в тексте — предупреждения модератору, запись не блокируется', async () => {
    const { sub, supplier } = await tree();
    const { product, contact_warnings } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Куртка',
      description: 'Пишите @seller_bot или звоните +7 999 123-45-67, размеры 40 42 44',
      price_rub: 999_00,
      old_price_rub: 1500_00,
    });
    expect(product.status).toBe('draft');
    expect(contact_warnings).toEqual([
      { field: 'description', kind: 'username', match: '@seller_bot' },
      { field: 'description', kind: 'phone', match: '+7 999 123-45-67' },
    ]);
  });

  it('ссылки и цены: корневая категория, чужой поставщик, старая цена ≤ цены — 400', async () => {
    const { root, sub, supplier } = await tree();
    const base = { supplier_id: supplier.id, category_id: sub.id, title: 'T', price_rub: 100 };
    expect(
      (await writeError(writer.createProduct(actor, { ...base, category_id: root.id }))).fields,
    ).toEqual({ category_id: 'нужна подкатегория, а не корневая категория' });
    expect(
      (
        await writeError(
          writer.createProduct(actor, {
            ...base,
            supplier_id: '01900000-0000-7000-8000-000000000000',
          }),
        )
      ).fields,
    ).toEqual({ supplier_id: 'не найден' });
    expect(
      (await writeError(writer.createProduct(actor, { ...base, old_price_rub: 100 }))).fields,
    ).toHaveProperty('old_price_rub');

    // Цена поднята выше старой одной правкой — проверка по итоговой паре.
    const { product } = await writer.createProduct(actor, { ...base, old_price_rub: 200 });
    const error = await writeError(writer.updateProduct(actor, product.id, { price_rub: 300 }));
    expect(error.fields).toEqual({ old_price_rub: 'старая цена должна быть больше цены' });
  });

  it('публикация ставит published_at; версия каталога +1 на операцию', async () => {
    const { sub, supplier } = await tree();
    const { product } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Новинка',
      price_rub: 500_00,
    });
    expect(product.published_at).toBeNull();
    const version = await catalogVersion();
    const published = await writer.setProductStatus(actor, product.id, 'published');
    expect(published.product.published_at).toBeInstanceOf(Date);
    expect(await catalogVersion()).toBe(version + 1);
    const archived = await writer.setProductStatus(actor, product.id, 'archived');
    expect(archived.product.published_at).toEqual(published.product.published_at);
    const log = await auditFor(product.id);
    expect(log.map((e) => e.action)).toEqual(['create', 'update', 'update']);
    expect(log[2]?.diff).toEqual({ status: ['published', 'archived'] });
  });

  it('товар стал Hot — задача product_hot (прогрев пресета hot); Hot → Hot и снятие — нет', async () => {
    const { sub, supplier } = await tree();
    const { product } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Горячий',
      price_rub: 100,
    });
    const before = (await jobs()).length;
    await writer.updateProduct(actor, product.id, { is_hot: true });
    await writer.updateProduct(actor, product.id, { is_hot: true, title: 'Всё ещё горячий' });
    await writer.updateProduct(actor, product.id, { is_hot: false });
    await writer.setProductStatus(actor, product.id, 'published');
    expect((await jobs()).slice(before)).toEqual([
      { target: 'product_hot', product_id: product.id },
    ]);

    // Создание сразу Hot задачу не ставит: фото ещё нет, их задачи прочитают is_hot сами.
    const { product: hot } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Сразу горячий',
      price_rub: 100,
      is_hot: true,
    });
    expect((await jobs()).slice(before)).toEqual([
      { target: 'product_hot', product_id: product.id },
    ]);
    expect(hot.is_hot).toBe(true);
  });

  it('фото: pending-строка и задача в одной транзакции, порядок, удаление', async () => {
    const { sub, supplier } = await tree();
    const { product } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'С фото',
      price_rub: 1,
    });
    const before = (await jobs()).length;
    const first = await writer.addProductImage(actor, product.id, 'uploads/a.jpg');
    const second = await writer.addProductImage(actor, product.id, 'uploads/b.jpg');
    expect(first).toMatchObject({ status: 'pending', upload_key: 'uploads/a.jpg', sort_order: 0 });
    expect(second.sort_order).toBe(1);
    expect((await jobs()).slice(before)).toEqual([
      { target: 'product_image', image_id: first.id },
      { target: 'product_image', image_id: second.id },
    ]);

    expect(
      (await writeError(writer.reorderProductImages(actor, product.id, [second.id]))).fields,
    ).toHaveProperty('ids');
    await writer.reorderProductImages(actor, product.id, [second.id, first.id]);
    const order = await testDb.db
      .selectFrom('product_images')
      .select('id')
      .where('product_id', '=', product.id)
      .orderBy('sort_order')
      .execute();
    expect(order.map((r) => r.id)).toEqual([second.id, first.id]);

    const other = await tree();
    const { product: foreign } = await writer.createProduct(actor, {
      supplier_id: other.supplier.id,
      category_id: other.sub.id,
      title: 'Чужой',
      price_rub: 1,
    });
    expect(
      (await writeError(writer.deleteProductImage(actor, foreign.id, first.id))).statusCode,
    ).toBe(404);
    await writer.deleteProductImage(actor, product.id, first.id);
  });
});

describe('транзакционность: ошибка — ни записи, ни задачи', () => {
  it('сбой постановки задачи откатывает строку фото и журнал', async () => {
    const { sub, supplier } = await tree();
    const { product } = await writer.createProduct(actor, {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Откат',
      price_rub: 1,
    });
    const failingJobs: CatalogJobs = {
      async enqueueImage() {
        throw new Error('pg-boss недоступен');
      },
    };
    const broken = createCatalogWriter({ db: testDb.db, jobs: failingJobs });
    const version = await catalogVersion();
    await expect(broken.addProductImage(actor, product.id, 'uploads/x.jpg')).rejects.toThrow(
      'pg-boss недоступен',
    );
    expect(
      await testDb.db
        .selectFrom('product_images')
        .selectAll()
        .where('product_id', '=', product.id)
        .execute(),
    ).toEqual([]);
    expect(await auditFor(product.id)).toHaveLength(1);
    expect(await catalogVersion()).toBe(version);
  });

  it('writer.transaction: исключение после нескольких операций откатывает всё', async () => {
    const { sub, supplier } = await tree();
    const version = await catalogVersion();
    const jobsBefore = (await jobs()).length;
    const auditBefore = await testDb.db
      .selectFrom('audit_log')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    let productId = '';
    await expect(
      writer.transaction(async (w) => {
        const { product } = await w.createProduct(system, {
          supplier_id: supplier.id,
          category_id: sub.id,
          title: 'Импорт',
          price_rub: 10,
          source: 'import',
          external_ref: 'channel:1/42',
        });
        productId = product.id;
        await w.addProductImage(system, product.id, 'uploads/import.jpg');
        await w.setProductStatus(system, product.id, 'published');
        throw new Error('импорт прерван');
      }),
    ).rejects.toThrow('импорт прерван');
    expect(productId).not.toBe('');
    expect(
      await testDb.db.selectFrom('products').selectAll().where('id', '=', productId).execute(),
    ).toEqual([]);
    expect((await jobs()).length).toBe(jobsBefore);
    const auditAfter = await testDb.db
      .selectFrom('audit_log')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    expect(auditAfter.n).toBe(auditBefore.n);
    expect(await catalogVersion()).toBe(version);
  });

  it('writer.transaction: успешный пакет — одна новая версия каталога, журнал от системы', async () => {
    const { sub, supplier } = await tree();
    const version = await catalogVersion();
    const { product } = await writer.transaction(async (w) => {
      const created = await w.createProduct(system, {
        supplier_id: supplier.id,
        category_id: sub.id,
        title: 'Пакет',
        price_rub: 10,
        source: 'import',
        external_ref: 'channel:1/43',
      });
      await w.setProductStatus(system, created.product.id, 'published');
      return created;
    });
    expect(product).toMatchObject({ source: 'import', external_ref: 'channel:1/43' });
    expect(await catalogVersion()).toBe(version + 1);
    expect((await auditFor(product.id)).every((e) => e.actor_id === null)).toBe(true);
  });

  it('pgBossCatalogJobs вне транзакции не ставит задачу', async () => {
    const calls = fakeBoss.calls;
    await expect(
      pgBossCatalogJobs(fakeBoss).enqueueImage(testDb.db, {
        target: 'product_image',
        image_id: '01900000-0000-7000-8000-000000000000',
      }),
    ).rejects.toThrow(/внутри транзакции/);
    expect(fakeBoss.calls).toBe(calls);
  });
});

describe('FAQ приложения', () => {
  it('те же блоки ответа (другой порядок ключей в jsonb) — не правка', async () => {
    const item = await writer.createFaqItem(actor, {
      question: 'Как связаться?',
      answer_blocks: [
        { type: 'paragraph', text: 'Напишите поставщику.' },
        { type: 'bullets', items: ['Telegram', 'Сайт'] },
      ],
    });
    const version = await catalogVersion();
    const same = await writer.updateFaqItem(actor, item.id, {
      answer_blocks: [
        { text: 'Напишите поставщику.', type: 'paragraph' },
        { items: ['Telegram', 'Сайт'], type: 'bullets' },
      ],
    });
    expect(same.updated_at).toEqual(item.updated_at);
    expect(await catalogVersion()).toBe(version);
    const changed = await writer.updateFaqItem(actor, item.id, { is_active: false });
    expect(changed.is_active).toBe(false);
    expect(await catalogVersion()).toBe(version + 1);
  });
});
