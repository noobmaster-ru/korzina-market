import {
  categoryResponseSchema,
  errorResponseSchema,
  faqResponseSchema,
  type ProductCardDto,
  productDetailSchema,
  productPageSchema,
  tilesResponseSchema,
} from '@tema/contracts';
import { createImgproxySigner } from '@tema/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, TEST_IMGPROXY, type TestContext } from '../helpers.ts';
import {
  call,
  collectPages,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
  THUMBHASH,
  withQuery,
} from './fixtures.ts';

// Публичный каталог (§6.2): категории, товары подкатегории и «Все товары» с сортировками
// [9320] и keyset-курсором, «Акции», «Горячие», страница товара, плитки, FAQ. Всё видно без
// доступа [решение 5] — тесты ходят пользователем без триала.

let ctx: TestContext;
let user: SignedIn;
const ids: Record<string, string> = {};
const signer = createImgproxySigner(TEST_IMGPROXY);

beforeAll(async () => {
  ctx = await createTestContext();
  await relaxRateLimits(ctx.db);
  const db = ctx.db;

  ids.newYear = await insertCategory(db, 'Новый Год', null, { sortOrder: 0 });
  ids.women = await insertCategory(db, 'Женщинам', null, { sortOrder: 1 });
  ids.offRoot = await insertCategory(db, 'Выключенная', null, { sortOrder: 2, isActive: false });
  ids.dresses = await insertCategory(db, 'Платья', ids.women, {
    sortOrder: 2,
    image: 'categories/dresses.png',
  });
  ids.skirts = await insertCategory(db, 'Юбки', ids.women, { sortOrder: 1 });
  ids.hiddenSub = await insertCategory(db, 'Скрытая', ids.women, { sortOrder: 3, isActive: false });
  ids.offSub = await insertCategory(db, 'Под выключенной', ids.offRoot);
  ids.gifts = await insertCategory(db, 'Подарки', ids.newYear);

  ids.supplier = await insertSupplier(db, { name: '🔥 Модный Дом' });
  ids.offSupplier = await insertSupplier(db, { name: 'Выключенный', isActive: false });

  const base = { supplierId: ids.supplier, categoryId: ids.dresses };
  ids.red = await insertProduct(db, {
    ...base,
    title: 'Платье красное',
    description: 'Шёлк, длина миди',
    price: 150_000,
    oldPrice: 200_000,
    isHot: true,
    publishedAt: '2026-09-01T10:00:00.000001Z',
    images: ['products/red-2.png', 'products/red-1.png'],
  });
  ids.blue = await insertProduct(db, {
    ...base,
    title: 'Платье синее',
    price: 99_900,
    oldPrice: 150_000,
    publishedAt: '2026-09-02T10:00:00.000001Z',
  });
  ids.green = await insertProduct(db, {
    ...base,
    title: 'Платье зелёное',
    price: 150_000,
    isHot: true,
    publishedAt: '2026-09-03T10:00:00.000001Z',
  });
  // Та же миллисекунда, что у зелёного: курсор должен различать микросекунды.
  ids.black = await insertProduct(db, {
    ...base,
    title: 'Платье чёрное',
    price: 50_000,
    oldPrice: 400_000,
    publishedAt: '2026-09-03T10:00:00.000002Z',
  });
  ids.skirt = await insertProduct(db, {
    supplierId: ids.supplier,
    categoryId: ids.skirts,
    title: 'Юбка миди',
    price: 70_000,
    publishedAt: '2026-09-04T10:00:00Z',
  });
  ids.gift = await insertProduct(db, {
    supplierId: ids.supplier,
    categoryId: ids.gifts,
    title: 'Подарочный набор',
    price: 10_000,
    publishedAt: '2026-09-05T10:00:00Z',
  });
  // Невидимые: черновик, архив, выключенный поставщик, выключенные категории.
  ids.draft = await insertProduct(db, { ...base, title: 'Черновик', price: 1, status: 'draft' });
  ids.archived = await insertProduct(db, {
    ...base,
    title: 'Архив',
    price: 1,
    status: 'archived',
    oldPrice: 2,
    isHot: true,
  });
  ids.offSupplierProduct = await insertProduct(db, {
    ...base,
    supplierId: ids.offSupplier,
    title: 'У выключенного',
    price: 1,
    oldPrice: 2,
    isHot: true,
  });
  ids.hiddenProduct = await insertProduct(db, {
    supplierId: ids.supplier,
    categoryId: ids.hiddenSub,
    title: 'В скрытой',
    price: 1,
  });
  ids.offRootProduct = await insertProduct(db, {
    supplierId: ids.supplier,
    categoryId: ids.offSub,
    title: 'Под выключенной корневой',
    price: 1,
  });
  // Фото, которые не готовы, не отдаются.
  await db
    .insertInto('product_images')
    .values([
      { product_id: ids.red, upload_key: 'uploads/pending.png', status: 'pending', sort_order: 5 },
      {
        product_id: ids.red,
        upload_key: 'uploads/failed.png',
        status: 'failed',
        error: 'битый файл',
        sort_order: 6,
      },
    ])
    .execute();

  user = await signIn(ctx);
});

afterAll(async () => {
  await ctx?.close();
});

const get = (url: string, headers?: Record<string, string>) =>
  call(ctx, user.token, 'GET', url, { headers });

async function productPage(url: string) {
  const response = await get(url);
  expect(response.statusCode, response.body).toBe(200);
  return productPageSchema.parse(response.json());
}

const titles = (items: readonly ProductCardDto[]) => items.map((item) => item.title);

describe('GET /v1/categories/:id', () => {
  it('корневая: активные подкатегории по sort_order, миниатюра — пресет thumb', async () => {
    const response = await get(`/api/v1/categories/${ids.women}`);
    expect(response.statusCode).toBe(200);
    expect(categoryResponseSchema.parse(response.json())).toEqual({
      id: ids.women,
      title: 'Женщинам',
      parent_id: null,
      children: [
        { id: ids.skirts, title: 'Юбки', image: null },
        {
          id: ids.dresses,
          title: 'Платья',
          image: signer.sources('categories/dresses.png', 'thumb'),
        },
      ],
    });
  });

  it('подкатегория: без детей, с parent_id', async () => {
    const body = categoryResponseSchema.parse(
      (await get(`/api/v1/categories/${ids.dresses}`)).json(),
    );
    expect(body).toMatchObject({ id: ids.dresses, parent_id: ids.women, children: [] });
  });

  it('выключенная категория, подкатегория выключенной и несуществующая — 404', async () => {
    for (const id of [ids.offRoot, ids.offSub, ids.hiddenSub, crypto.randomUUID()]) {
      const response = await get(`/api/v1/categories/${id}`);
      expect(response.statusCode, id).toBe(404);
      expect(errorResponseSchema.parse(response.json()).error.code).toBe('not_found');
      expect(response.headers.etag).toBeUndefined();
    }
  });

  it('id не uuid — 400', async () => {
    expect((await get('/api/v1/categories/not-a-uuid')).statusCode).toBe(400);
  });
});

describe('GET /v1/categories/:id/products', () => {
  const url = (id: string, query: Record<string, string | number | undefined> = {}) =>
    withQuery(`/api/v1/categories/${id}/products`, query);

  it('по умолчанию «Новинки»: published_at DESC, микросекунды различаются', async () => {
    const page = await productPage(url(ids.dresses as string));
    expect(titles(page.items)).toEqual([
      'Платье чёрное',
      'Платье зелёное',
      'Платье синее',
      'Платье красное',
    ]);
    expect(page.next_cursor).toBeNull();
  });

  it('«Дешевле» и «Дороже»: при равной цене порядок по id', async () => {
    const asc = await productPage(url(ids.dresses as string, { sort: 'price_asc' }));
    expect(asc.items.map((item) => item.price)).toEqual([50_000, 99_900, 150_000, 150_000]);
    const desc = await productPage(url(ids.dresses as string, { sort: 'price_desc' }));
    expect(desc.items.map((item) => item.price)).toEqual([150_000, 150_000, 99_900, 50_000]);
    // Равные цены: asc — id по возрастанию, desc — по убыванию (обратный порядок).
    expect(desc.items.map((item) => item.id)).toEqual(asc.items.map((item) => item.id).reverse());
  });

  it.each(['new', 'price_asc', 'price_desc'] as const)(
    'keyset по страницам в 1 запись (%s) = одна страница, без повторов и пропусков',
    async (sort) => {
      const whole = await productPage(url(ids.dresses as string, { sort }));
      const paged = await collectPages((cursor) =>
        productPage(url(ids.dresses as string, { sort, limit: 1, cursor: cursor ?? undefined })),
      );
      expect(paged.pages).toBe(4);
      expect(paged.items.map((item) => item.id)).toEqual(whole.items.map((item) => item.id));
    },
  );

  it('корневая — «Все товары» активных подкатегорий, скрытые не видны', async () => {
    const page = await productPage(url(ids.women as string));
    expect(titles(page.items)).toEqual([
      'Юбка миди',
      'Платье чёрное',
      'Платье зелёное',
      'Платье синее',
      'Платье красное',
    ]);
  });

  it('карточка: цены в копейках, скидка по §6.2, Hot, только готовые фото по порядку (card)', async () => {
    const page = await productPage(url(ids.dresses as string, { sort: 'price_desc' }));
    const red = page.items.find((item) => item.id === ids.red);
    expect(red).toEqual({
      id: ids.red,
      title: 'Платье красное',
      price: 150_000,
      old_price: 200_000,
      discount_percent: 25,
      is_hot: true,
      images: [
        {
          ...signer.sources('products/red-2.png', 'card'),
          width: 900,
          height: 1100,
          thumbhash: THUMBHASH.toString('base64'),
        },
        {
          ...signer.sources('products/red-1.png', 'card'),
          width: 900,
          height: 1100,
          thumbhash: THUMBHASH.toString('base64'),
        },
      ],
    });
    const green = page.items.find((item) => item.id === ids.green);
    expect(green).toMatchObject({ old_price: null, discount_percent: null, images: [] });
    // В общих ответах нет пользовательских полей (§6.2 «DTO товара»).
    expect(Object.keys(red ?? {})).not.toContain('is_favorite');
  });

  it('невидимая категория — 404; битый курсор и курсор другой сортировки — 400', async () => {
    expect((await get(url(ids.hiddenSub as string))).statusCode).toBe(404);
    expect((await get(url(ids.offRoot as string))).statusCode).toBe(404);
    expect((await get(url(ids.dresses as string, { cursor: 'not!base64' }))).statusCode).toBe(400);
    expect((await get(url(ids.dresses as string, { cursor: 'W10' }))).statusCode).toBe(400);
    const first = await productPage(url(ids.dresses as string, { limit: 1 }));
    const foreign = await get(
      url(ids.dresses as string, { sort: 'price_asc', cursor: first.next_cursor ?? '' }),
    );
    expect(foreign.statusCode).toBe(400);
    expect((await get(url(ids.dresses as string, { sort: 'popular' }))).statusCode).toBe(400);
    expect((await get(url(ids.dresses as string, { limit: 31 }))).statusCode).toBe(400);
  });
});

describe('«Акции», «Горячие предложения»', () => {
  it('«Акции» — только видимые товары со старой ценой, с сортировками', async () => {
    const page = await productPage('/api/v1/promo/products');
    expect(titles(page.items)).toEqual(['Платье чёрное', 'Платье синее', 'Платье красное']);
    expect(page.items.map((item) => item.discount_percent)).toEqual([88, 33, 25]);
    const asc = await productPage('/api/v1/promo/products?sort=price_asc');
    expect(asc.items.map((item) => item.price)).toEqual([50_000, 99_900, 150_000]);
  });

  it('«Горячие» — только is_hot, новые сначала, фото в пресете hot', async () => {
    const page = await productPage('/api/v1/hot/products');
    expect(titles(page.items)).toEqual(['Платье зелёное', 'Платье красное']);
    const red = page.items.find((item) => item.id === ids.red);
    expect(red?.images[0]?.avif).toEqual(signer.sources('products/red-2.png', 'hot').avif);
    const paged = await collectPages((cursor) =>
      productPage(withQuery('/api/v1/hot/products', { limit: 1, cursor: cursor ?? undefined })),
    );
    expect(titles(paged.items)).toEqual(titles(page.items));
  });

  it('список «Горячие предложения» [9455]: только видимые Hot, сортировки «Акций», фото — card', async () => {
    // Третий Hot — дешевле и новее остальных: «Новинки» и «Дешевле» дают разный порядок.
    await ctx.db
      .updateTable('products')
      .set({ is_hot: true })
      .where('id', '=', ids.gift as string)
      .execute();
    const url = (query: Record<string, string | number | undefined> = {}) =>
      withQuery('/api/v1/hot/list', query);

    // Архив и товар выключенного поставщика тоже Hot, но не видны.
    const page = await productPage(url());
    expect(titles(page.items)).toEqual(['Подарочный набор', 'Платье зелёное', 'Платье красное']);
    const red = page.items.find((item) => item.id === ids.red);
    expect(red?.images.map((image) => image.avif)).toEqual(
      ['products/red-2.png', 'products/red-1.png'].map((key) => signer.sources(key, 'card').avif),
    );
    const asc = await productPage(url({ sort: 'price_asc' }));
    expect(asc.items.map((item) => item.price)).toEqual([10_000, 150_000, 150_000]);
    const desc = await productPage(url({ sort: 'price_desc' }));
    expect(desc.items.map((item) => item.id)).toEqual(asc.items.map((item) => item.id).reverse());

    for (const sort of ['new', 'price_asc', 'price_desc'] as const) {
      const whole = await productPage(url({ sort }));
      const paged = await collectPages((cursor) =>
        productPage(url({ sort, limit: 1, cursor: cursor ?? undefined })),
      );
      expect(paged.pages, sort).toBe(3);
      expect(
        paged.items.map((item) => item.id),
        sort,
      ).toEqual(whole.items.map((item) => item.id));
    }
    const first = await productPage(url({ limit: 1 }));
    const foreign = await get(url({ sort: 'price_asc', cursor: first.next_cursor ?? '' }));
    expect(foreign.statusCode).toBe(400);
    expect((await get(url({ sort: 'popular' }))).statusCode).toBe(400);
  });
});

describe('GET /v1/products/:id', () => {
  it('галерея (gallery), описание, supplier {id, name} — имя видно без доступа (§19 п. 17)', async () => {
    const response = await get(`/api/v1/products/${ids.red}`);
    expect(response.statusCode).toBe(200);
    const body = productDetailSchema.parse(response.json());
    expect(body).toEqual({
      id: ids.red,
      title: 'Платье красное',
      description: 'Шёлк, длина миди',
      price: 150_000,
      old_price: 200_000,
      discount_percent: 25,
      is_hot: true,
      images: ['products/red-2.png', 'products/red-1.png'].map((key) => ({
        ...signer.sources(key, 'gallery'),
        width: 900,
        height: 1100,
        thumbhash: THUMBHASH.toString('base64'),
      })),
      supplier: { id: ids.supplier, name: '🔥 Модный Дом' },
    });
  });

  it('невидимый товар — 404', async () => {
    for (const key of [
      'draft',
      'archived',
      'offSupplierProduct',
      'hiddenProduct',
      'offRootProduct',
    ]) {
      expect((await get(`/api/v1/products/${ids[key]}`)).statusCode, key).toBe(404);
    }
  });
});

describe('плитки и FAQ', () => {
  it('GET /v1/tiles: плитки по sort_order, картинка — пресет tile', async () => {
    await ctx.db
      .insertInto('tiles')
      .values([
        { title: 'Женщинам', target_type: 'category', target_id: ids.women, sort_order: 1 },
        { title: 'Акции', target_type: 'promo', sort_order: 0, image_key: 'tiles/promo.png' },
      ])
      .execute();
    const response = await get('/api/v1/tiles');
    expect(response.statusCode).toBe(200);
    const body = tilesResponseSchema.parse(response.json());
    expect(body.tiles.map((tile) => tile.title)).toEqual(['Акции', 'Женщинам']);
    expect(body.tiles[0]?.image).toEqual(signer.sources('tiles/promo.png', 'tile'));
  });

  it('GET /v1/faq: активные вопросы по порядку, блоки ответа как есть', async () => {
    await ctx.db
      .insertInto('faq_items')
      .values([
        {
          question: 'Как найти поставщика?',
          answer_blocks: JSON.stringify([
            { type: 'paragraph', text: 'Откройте каталог.' },
            { type: 'bullets', items: ['Плитки', 'Поиск'] },
          ]),
          sort_order: 1,
        },
        { question: 'Скрытый', answer_blocks: '[]', sort_order: 0, is_active: false },
        { question: 'Первый', answer_blocks: '[]', sort_order: 0 },
      ])
      .execute();
    const response = await get('/api/v1/faq');
    expect(response.statusCode).toBe(200);
    const body = faqResponseSchema.parse(response.json());
    expect(body.items.map((item) => item.question)).toEqual(['Первый', 'Как найти поставщика?']);
    expect(body.items[1]?.answer_blocks).toEqual([
      { type: 'paragraph', text: 'Откройте каталог.' },
      { type: 'bullets', items: ['Плитки', 'Поиск'] },
    ]);
  });
});
