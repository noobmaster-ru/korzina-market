import type {
  AdminCategory,
  AdminFaqItem,
  AdminProduct,
  AdminProductImage,
  AdminSupplier,
  AdminTile,
} from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminTestContext,
  auditOf,
  createAdminTestContext,
  json,
  type TestAdmin,
} from './helpers.ts';

// Ресурсы каталога admin API (PLAN §11) поверх CatalogWriter (§9): каждая запись — строка
// `audit_log` с автором и IP, версия каталога (§6.4) растёт, картинки — задача `images.process`
// (§10) и ответ 202, ошибки — `{error: {code, message, fields}}` для форм Refine.

let t: AdminTestContext;
let moderator: TestAdmin;
let cookie: string;

beforeAll(async () => {
  t = await createAdminTestContext();
  moderator = await t.createAdmin('moderator');
  cookie = await t.login(moderator);
});

afterAll(async () => {
  await t?.close();
});

const api = (path: string) => `/api/admin/v1/${path}`;

async function call<T = Record<string, unknown>>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  expected = 200,
): Promise<T> {
  const response = await t.request(method, api(path), { cookie, body });
  expect(response.statusCode, `${method} ${path}: ${response.body}`).toBe(expected);
  return json<T>(response);
}

async function lastAudit(entity: string, entityId: string | null) {
  return (await auditOf(t.db, { entity, entityId })).at(-1);
}

let seq = 0;
async function tree() {
  seq++;
  const root = await call<AdminCategory>('POST', 'categories', { title: `Корень ${seq}` });
  const sub = await call<AdminCategory>('POST', 'categories', {
    title: `Подкатегория ${seq}`,
    parent_id: root.id,
  });
  const supplier = await call<AdminSupplier>('POST', 'suppliers', {
    name: `Поставщик ${seq}`,
    category_ids: [root.id],
  });
  return { root, sub, supplier };
}

describe('категории', () => {
  it('создание, правка, журнал с автором и IP, версия каталога растёт', async () => {
    const version = await t.catalogVersion();
    const root = await call<AdminCategory>('POST', 'categories', { title: '  Одежда  ' });
    expect(root).toMatchObject({ title: 'Одежда', parent_id: null, image: null, product_count: 0 });
    expect(await t.catalogVersion()).toBe(version + 1);
    expect(await lastAudit('categories', root.id)).toMatchObject({
      action: 'create',
      actor_id: moderator.id,
      ip: '127.0.0.1',
    });

    const updated = await call<AdminCategory>('PATCH', `categories/${root.id}`, {
      title: 'Одежда и обувь',
      is_active: false,
    });
    expect(updated).toMatchObject({ title: 'Одежда и обувь', is_active: false });
    expect(await t.catalogVersion()).toBe(version + 2);
    expect(await lastAudit('categories', root.id)).toMatchObject({
      action: 'update',
      diff: { title: ['Одежда', 'Одежда и обувь'], is_active: [true, false] },
    });

    // Правка без изменений — без журнала и без новой версии.
    await call('PATCH', `categories/${root.id}`, { title: 'Одежда и обувь' });
    expect(await t.catalogVersion()).toBe(version + 2);

    expect(await call<AdminCategory>('GET', `categories/${root.id}`)).toMatchObject({
      id: root.id,
      title: 'Одежда и обувь',
    });
  });

  it('дерево в 2 уровня: 400 с полем parent_id; удаление с подкатегориями — 409', async () => {
    const { root, sub } = await tree();
    const deep = await t.request('POST', api('categories'), {
      cookie,
      body: { title: 'Третий уровень', parent_id: sub.id },
    });
    expect(deep.statusCode).toBe(400);
    expect(json(deep)).toMatchObject({
      error: { code: 'bad_request', fields: { parent_id: expect.any(String) } },
    });

    const blocked = await t.request('DELETE', api(`categories/${root.id}`), { cookie });
    expect(blocked.statusCode).toBe(409);
    expect(json(blocked)).toMatchObject({ error: { code: 'conflict' } });
  });

  it('список: фильтр по родителю, поиск, окно страницы, total', async () => {
    const { root } = await tree();
    const second = await call<AdminCategory>('POST', 'categories', {
      title: 'Вторая %_ подкатегория',
      parent_id: root.id,
    });
    const children = await call<{ items: AdminCategory[]; total: number }>(
      'GET',
      `categories?parent_id=${root.id}&_sort=sort_order&_order=asc`,
    );
    expect(children.total).toBe(2);
    expect(children.items.map((item) => item.parent_id)).toEqual([root.id, root.id]);

    const found = await call<{ items: AdminCategory[]; total: number }>(
      'GET',
      `categories?q=${encodeURIComponent('%_')}`,
    );
    expect(found.items.map((item) => item.id)).toEqual([second.id]);

    const roots = await call<{ items: AdminCategory[]; total: number }>(
      'GET',
      'categories?parent_id=root&_start=0&_end=1',
    );
    expect(roots.items).toHaveLength(1);
    expect(roots.total).toBeGreaterThan(1);

    const bad = await t.request('GET', api('categories?_start=0&_end=500'), { cookie });
    expect(bad.statusCode).toBe(400);
  });

  it('порядок перетаскиванием внутри родителя', async () => {
    const { root, sub } = await tree();
    const second = await call<AdminCategory>('POST', 'categories', {
      title: 'Б',
      parent_id: root.id,
    });
    await call('PUT', 'categories/order', { parent_id: root.id, ids: [second.id, sub.id] });
    const list = await call<{ items: AdminCategory[] }>(
      'GET',
      `categories?parent_id=${root.id}&_sort=sort_order`,
    );
    expect(list.items.map((item) => item.id)).toEqual([second.id, sub.id]);
    // Порядок подкатегорий журналируется на родителе.
    expect(await lastAudit('categories', root.id)).toMatchObject({
      action: 'reorder',
      diff: { ids: [second.id, sub.id] },
    });
  });

  it('картинка: 202 и задача images.process; удаление картинки', async () => {
    const { sub } = await tree();
    const response = await t.request('PUT', api(`categories/${sub.id}/image`), {
      cookie,
      body: { upload_key: 'uploads/cat.jpg' },
    });
    expect(response.statusCode).toBe(202);
    expect(json(response)).toEqual({ status: 'processing' });
    expect(await t.jobs()).toContainEqual({
      target: 'category_image',
      category_id: sub.id,
      upload_key: 'uploads/cat.jpg',
    });
    const cleared = await call<AdminCategory>('DELETE', `categories/${sub.id}/image`);
    expect(cleared.image).toBeNull();

    const badKey = await t.request('PUT', api(`categories/${sub.id}/image`), {
      cookie,
      body: { upload_key: 'images/../secret' },
    });
    expect(badKey.statusCode).toBe(400);
  });

  it('несуществующая — 404', async () => {
    const response = await t.request(
      'GET',
      api('categories/0190aaaa-0000-7000-8000-000000000000'),
      {
        cookie,
      },
    );
    expect(response.statusCode).toBe(404);
    expect(json(response)).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('плитки', () => {
  it('CRUD, цель — корневая категория, порядок, журнал', async () => {
    const { root } = await tree();
    const tile = await call<AdminTile>('POST', 'tiles', {
      title: 'Одежда',
      target_type: 'category',
      target_id: root.id,
    });
    expect(tile).toMatchObject({ target_type: 'category', target_id: root.id, image: null });
    const promo = await call<AdminTile>('POST', 'tiles', { title: 'Акции', target_type: 'promo' });

    const mismatched = await t.request('POST', api('tiles'), {
      cookie,
      body: { title: 'Без цели', target_type: 'category' },
    });
    expect(mismatched.statusCode).toBe(400);
    expect(json(mismatched)).toMatchObject({
      error: { fields: { target_id: expect.any(String) } },
    });

    await call('PUT', 'tiles/order', { ids: [promo.id, tile.id] });
    const list = await call<{ items: AdminTile[] }>('GET', 'tiles?_sort=sort_order');
    const order = list.items
      .map((item) => item.id)
      .filter((id) => id === tile.id || id === promo.id);
    expect(order).toEqual([promo.id, tile.id]);

    expect(await call<AdminTile>('PATCH', `tiles/${promo.id}`, { title: 'Скидки' })).toMatchObject({
      title: 'Скидки',
    });
    const image = await t.request('PUT', api(`tiles/${promo.id}/image`), {
      cookie,
      body: { upload_key: 'uploads/tile.png' },
    });
    expect(image.statusCode).toBe(202);
    expect(await t.jobs()).toContainEqual({
      target: 'tile_image',
      tile_id: promo.id,
      upload_key: 'uploads/tile.png',
    });

    await call('DELETE', `tiles/${promo.id}`);
    expect(await lastAudit('tiles', promo.id)).toMatchObject({
      action: 'delete',
      actor_id: moderator.id,
    });
    expect((await t.request('GET', api(`tiles/${promo.id}`), { cookie })).statusCode).toBe(404);
  });
});

describe('FAQ приложения', () => {
  it('блоки абзацев и списков, порядок, выключение', async () => {
    const first = await call<AdminFaqItem>('POST', 'faq', {
      question: 'Как связаться с поставщиком?',
      answer_blocks: [
        { type: 'paragraph', text: 'Откройте карточку товара.' },
        { type: 'bullets', items: ['Telegram', 'WhatsApp'] },
      ],
    });
    expect(first.answer_blocks).toEqual([
      { type: 'paragraph', text: 'Откройте карточку товара.' },
      { type: 'bullets', items: ['Telegram', 'WhatsApp'] },
    ]);
    const second = await call<AdminFaqItem>('POST', 'faq', {
      question: 'Как оплатить?',
      answer_blocks: [{ type: 'paragraph', text: 'Картой или Stars.' }],
    });
    await call('PUT', 'faq/order', { ids: [second.id, first.id] });
    const list = await call<{ items: AdminFaqItem[] }>('GET', 'faq?_sort=sort_order');
    expect(list.items.map((item) => item.id)).toEqual([second.id, first.id]);

    const off = await call<AdminFaqItem>('PATCH', `faq/${first.id}`, { is_active: false });
    expect(off.is_active).toBe(false);
    const active = await call<{ items: AdminFaqItem[] }>('GET', 'faq?is_active=true');
    expect(active.items.map((item) => item.id)).toEqual([second.id]);

    const empty = await t.request('POST', api('faq'), {
      cookie,
      body: { question: 'Пустой ответ', answer_blocks: [] },
    });
    expect(empty.statusCode).toBe(400);
    expect(json(empty)).toMatchObject({ error: { fields: { answer_blocks: expect.any(String) } } });

    await call('DELETE', `faq/${first.id}`);
    expect(await lastAudit('faq_items', first.id)).toMatchObject({ action: 'delete' });
  });
});

describe('поставщики', () => {
  it('создание с контактами и категориями: контакты нормализуются, журнал', async () => {
    const { root } = await tree();
    const version = await t.catalogVersion();
    const supplier = await call<AdminSupplier>('POST', 'suppliers', {
      name: 'Магазин 🌸',
      description: 'Одежда оптом',
      category_ids: [root.id],
      contacts: [
        { type: 'telegram', value: '@shop_owner' },
        { type: 'whatsapp', value: '+7 999 123-45-67' },
      ],
    });
    expect(supplier).toMatchObject({
      name: 'Магазин 🌸',
      description: 'Одежда оптом',
      category_ids: [root.id],
      avatar: null,
      is_active: true,
      is_top: false,
      source: 'manual',
      product_count: 0,
    });
    expect(supplier.contacts.map(({ type, value }) => ({ type, value }))).toEqual([
      { type: 'telegram', value: 'https://t.me/shop_owner' },
      { type: 'whatsapp', value: 'https://wa.me/79991234567' },
    ]);
    expect(await t.catalogVersion()).toBe(version + 1);
    expect(await lastAudit('suppliers', supplier.id)).toMatchObject({
      action: 'create',
      actor_id: moderator.id,
    });
  });

  it('неверный контакт — 400 с полем contacts.N.value; подкатегория вместо корневой — 400', async () => {
    const { sub } = await tree();
    const badContact = await t.request('POST', api('suppliers'), {
      cookie,
      body: {
        name: 'Плохой контакт',
        contacts: [
          { type: 'telegram', value: '@ok_name' },
          { type: 'website', value: 'javascript:alert(1)' },
        ],
      },
    });
    expect(badContact.statusCode).toBe(400);
    expect(json(badContact)).toMatchObject({
      error: { code: 'bad_request', fields: { 'contacts.1.value': expect.any(String) } },
    });

    const nested = await t.request('POST', api('suppliers'), {
      cookie,
      body: { name: 'Не та категория', category_ids: [sub.id] },
    });
    expect(nested.statusCode).toBe(400);
    expect(json(nested)).toMatchObject({ error: { fields: { category_ids: expect.any(String) } } });
  });

  it('правка заменяет категории и контакты целиком; список с фильтрами', async () => {
    const { root, supplier } = await tree();
    const other = await call<AdminCategory>('POST', 'categories', { title: 'Другая корневая' });
    const updated = await call<AdminSupplier>('PATCH', `suppliers/${supplier.id}`, {
      category_ids: [other.id],
      contacts: [{ type: 'vk', value: 'vk.com/shop' }],
      is_active: false,
    });
    expect(updated.category_ids).toEqual([other.id]);
    expect(updated.contacts).toMatchObject([
      { type: 'vk', value: 'https://vk.com/shop', sort_order: 0 },
    ]);
    expect(await lastAudit('suppliers', supplier.id)).toMatchObject({
      action: 'update',
      diff: { category_ids: [[root.id], [other.id]], is_active: [true, false] },
    });

    const byCategory = await call<{ items: AdminSupplier[]; total: number }>(
      'GET',
      `suppliers?category_id=${other.id}`,
    );
    expect(byCategory.items.map((item) => item.id)).toEqual([supplier.id]);
    const inactive = await call<{ items: AdminSupplier[] }>('GET', 'suppliers?is_active=false');
    expect(inactive.items.map((item) => item.id)).toContain(supplier.id);
    const byName = await call<{ items: AdminSupplier[] }>(
      'GET',
      `suppliers?q=${encodeURIComponent(supplier.name.toUpperCase())}`,
    );
    expect(byName.items.map((item) => item.id)).toEqual([supplier.id]);
  });

  it('«ТОП недели» [9453]: флаг при создании и правке, журнал, версия каталога, фильтр списка', async () => {
    const { supplier } = await tree();
    const top = await call<AdminSupplier>('POST', 'suppliers', {
      name: `ТОП ${seq}`,
      is_top: true,
    });
    expect(top.is_top).toBe(true);
    expect(await lastAudit('suppliers', top.id)).toMatchObject({
      action: 'create',
      diff: { is_top: [null, true] },
    });

    const version = await t.catalogVersion();
    const flagged = await call<AdminSupplier>('PATCH', `suppliers/${supplier.id}`, {
      is_top: true,
    });
    expect(flagged.is_top).toBe(true);
    expect(await t.catalogVersion()).toBe(version + 1);
    expect(await lastAudit('suppliers', supplier.id)).toMatchObject({
      action: 'update',
      diff: { is_top: [false, true] },
    });

    type Page = { items: AdminSupplier[]; total: number };
    const onlyTop = await call<Page>('GET', 'suppliers?is_top=true&_end=100');
    expect(onlyTop.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([top.id, supplier.id]),
    );
    expect(onlyTop.items.every((item) => item.is_top)).toBe(true);

    expect(
      (await call<AdminSupplier>('PATCH', `suppliers/${top.id}`, { is_top: false })).is_top,
    ).toBe(false);
    const notTop = await call<Page>('GET', 'suppliers?is_top=false&_end=100');
    expect(notTop.items.map((item) => item.id)).toContain(top.id);
    expect(notTop.items.every((item) => !item.is_top)).toBe(true);
    const bad = await t.request('GET', api('suppliers?is_top=yes'), { cookie });
    expect(bad.statusCode).toBe(400);
  });

  it('аватар 202 + задача; порядок; удаление с товарами — 409', async () => {
    const { sub, supplier } = await tree();
    const avatar = await t.request('PUT', api(`suppliers/${supplier.id}/avatar`), {
      cookie,
      body: { upload_key: 'uploads/avatar.webp' },
    });
    expect(avatar.statusCode).toBe(202);
    expect(await t.jobs()).toContainEqual({
      target: 'supplier_avatar',
      supplier_id: supplier.id,
      upload_key: 'uploads/avatar.webp',
    });
    expect(
      (await call<AdminSupplier>('DELETE', `suppliers/${supplier.id}/avatar`)).avatar,
    ).toBeNull();

    const second = await call<AdminSupplier>('POST', 'suppliers', { name: `Второй ${seq}` });
    await call('PUT', 'suppliers/order', { ids: [second.id, supplier.id] });
    const list = await call<{ items: AdminSupplier[] }>(
      'GET',
      'suppliers?_sort=sort_order&_end=100',
    );
    const order = list.items
      .map((item) => item.id)
      .filter((id) => id === second.id || id === supplier.id);
    expect(order).toEqual([second.id, supplier.id]);

    await call('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Товар',
      price_rub: 100_00,
    });
    const blocked = await t.request('DELETE', api(`suppliers/${supplier.id}`), { cookie });
    expect(blocked.statusCode).toBe(409);
    expect((await call<AdminSupplier>('GET', `suppliers/${supplier.id}`)).product_count).toBe(1);

    await call('DELETE', `suppliers/${second.id}`);
    expect(await lastAudit('suppliers', second.id)).toMatchObject({ action: 'delete' });
  });
});

describe('товары', () => {
  it('создание: копейки, скидка, предупреждение о контактах в описании (не блокирует)', async () => {
    const { sub, supplier } = await tree();
    const version = await t.catalogVersion();
    const product = await call<AdminProduct>('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Платье',
      description: 'Пишите @seller_bot или +7 999 000-11-22',
      price_rub: 999_00,
      old_price_rub: 1500_00,
      is_hot: true,
    });
    expect(product).toMatchObject({
      supplier: { id: supplier.id, name: supplier.name },
      category: { id: sub.id, parent_id: sub.parent_id },
      price_rub: 999_00,
      old_price_rub: 1500_00,
      discount_percent: 33,
      is_hot: true,
      status: 'draft',
      published_at: null,
      images: [],
    });
    expect(product.contact_warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'description', kind: 'username', match: '@seller_bot' }),
        expect.objectContaining({ field: 'description', kind: 'phone' }),
      ]),
    );
    expect(await t.catalogVersion()).toBe(version + 1);
    expect(await lastAudit('products', product.id)).toMatchObject({
      action: 'create',
      actor_id: moderator.id,
    });

    // GET отдаёт те же предупреждения.
    const read = await call<AdminProduct>('GET', `products/${product.id}`);
    expect(read.contact_warnings).toEqual(product.contact_warnings);
  });

  it('старая цена не больше цены — 400 с полем old_price_rub (и при частичной правке)', async () => {
    const { sub, supplier } = await tree();
    const bad = await t.request('POST', api('products'), {
      cookie,
      body: {
        supplier_id: supplier.id,
        category_id: sub.id,
        title: 'Цена',
        price_rub: 500_00,
        old_price_rub: 500_00,
      },
    });
    expect(bad.statusCode).toBe(400);
    expect(json(bad)).toMatchObject({ error: { fields: { old_price_rub: expect.any(String) } } });

    const product = await call<AdminProduct>('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Цена',
      price_rub: 500_00,
      old_price_rub: 700_00,
    });
    const partial = await t.request('PATCH', api(`products/${product.id}`), {
      cookie,
      body: { price_rub: 800_00 },
    });
    expect(partial.statusCode).toBe(400);
    expect(json(partial)).toMatchObject({
      error: { fields: { old_price_rub: expect.any(String) } },
    });

    const rootCategory = await t.request('POST', api('products'), {
      cookie,
      body: {
        supplier_id: supplier.id,
        category_id: sub.parent_id,
        title: 'В корне',
        price_rub: 1,
      },
    });
    expect(rootCategory.statusCode).toBe(400);
    expect(json(rootCategory)).toMatchObject({
      error: { fields: { category_id: expect.any(String) } },
    });
  });

  it('публикация и архив одним PATCH; список с фильтрами', async () => {
    const { root, sub, supplier } = await tree();
    const a = await call<AdminProduct>('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Куртка зимняя',
      price_rub: 5000_00,
    });
    const b = await call<AdminProduct>('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'Шапка',
      price_rub: 1000_00,
      old_price_rub: 1500_00,
      is_hot: true,
    });
    const published = await call<AdminProduct>('PATCH', `products/${a.id}`, {
      status: 'published',
    });
    expect(published.status).toBe('published');
    expect(published.published_at).not.toBeNull();
    expect(await lastAudit('products', a.id)).toMatchObject({
      action: 'update',
      diff: { status: ['draft', 'published'] },
    });

    type Page = { items: AdminProduct[]; total: number };
    const ids = (page: Page) => page.items.map((item) => item.id);
    expect(
      ids(
        await call<Page>('GET', `products?supplier_id=${supplier.id}&_sort=price_rub&_order=asc`),
      ),
    ).toEqual([b.id, a.id]);
    expect(
      ids(await call<Page>('GET', `products?category_id=${root.id}&status=published`)),
    ).toEqual([a.id]);
    expect(ids(await call<Page>('GET', `products?supplier_id=${supplier.id}&is_hot=true`))).toEqual(
      [b.id],
    );
    expect(
      ids(await call<Page>('GET', `products?supplier_id=${supplier.id}&has_old_price=true`)),
    ).toEqual([b.id]);
    expect(
      ids(
        await call<Page>(
          'GET',
          `products?supplier_id=${supplier.id}&q=${encodeURIComponent('ЗИМН')}`,
        ),
      ),
    ).toEqual([a.id]);

    await call('PATCH', `products/${a.id}`, { status: 'archived' });
    expect((await call<AdminProduct>('GET', `products/${a.id}`)).status).toBe('archived');
  });

  it('фото: 202 pending + задача, порядок, удаление, удаление товара', async () => {
    const { sub, supplier } = await tree();
    const product = await call<AdminProduct>('POST', 'products', {
      supplier_id: supplier.id,
      category_id: sub.id,
      title: 'С фото',
      price_rub: 100_00,
    });
    const photos: AdminProductImage[] = [];
    for (const key of ['uploads/one.jpg', 'uploads/two.jpg']) {
      const response = await t.request('POST', api(`products/${product.id}/images`), {
        cookie,
        body: { upload_key: key },
      });
      expect(response.statusCode).toBe(202);
      const image = json<AdminProductImage>(response);
      expect(image).toMatchObject({ status: 'pending', preview: null, error: null });
      photos.push(image);
      expect(await t.jobs()).toContainEqual({ target: 'product_image', image_id: image.id });
    }
    const [one, two] = photos as [AdminProductImage, AdminProductImage];

    // Готовое фото получает превью (пресет card) — строку заполняет worker.
    await t.db
      .updateTable('product_images')
      .set({
        status: 'ready',
        s3_key: 'images/abc.jpg',
        width: 800,
        height: 600,
        thumbhash: Buffer.from([1, 2, 3]),
      })
      .where('id', '=', two.id)
      .execute();

    await call('PUT', `products/${product.id}/images/order`, { ids: [two.id, one.id] });
    const read = await call<AdminProduct>('GET', `products/${product.id}`);
    expect(read.images.map((image) => image.id)).toEqual([two.id, one.id]);
    expect(read.images[0]?.preview?.webp.x2).toMatch(/^\/img\//);
    expect(read.images[1]?.preview).toBeNull();

    const partial = await t.request('PUT', api(`products/${product.id}/images/order`), {
      cookie,
      body: { ids: [one.id] },
    });
    expect(partial.statusCode).toBe(400);

    await call('DELETE', `products/${product.id}/images/${one.id}`);
    expect((await call<AdminProduct>('GET', `products/${product.id}`)).images).toHaveLength(1);
    const missing = await t.request('DELETE', api(`products/${product.id}/images/${one.id}`), {
      cookie,
    });
    expect(missing.statusCode).toBe(404);

    await call('DELETE', `products/${product.id}`);
    expect(await lastAudit('products', product.id)).toMatchObject({ action: 'delete' });
    expect((await t.request('GET', api(`products/${product.id}`), { cookie })).statusCode).toBe(
      404,
    );
  });
});
