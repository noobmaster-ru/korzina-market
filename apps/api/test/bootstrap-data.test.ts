import { bootstrapResponseSchema, tmaAuthorization } from '@tema/contracts';
import { createImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestContext,
  randomTelegramUser,
  signUser,
  TEST_IMGPROXY,
  type TestContext,
} from './helpers.ts';

// Данные bootstrap (§6.1 п. 2): доступ, избранное, плитки и дерево категорий с версией,
// курс KZT, шторка оплаты. Каталог — только видимое в Mini App (src/catalog/visibility.ts).

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx?.close();
});

async function bootstrap(tgUser = randomTelegramUser()) {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(signUser(tgUser)) },
  });
  expect(response.statusCode).toBe(200);
  return bootstrapResponseSchema.parse(response.json());
}

async function insertCategory(
  title: string,
  parentId: string | null,
  sortOrder: number,
  isActive = true,
) {
  const row = await ctx.db
    .insertInto('categories')
    .values({ title, parent_id: parentId, sort_order: sortOrder, is_active: isActive })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

describe('bootstrap: новый пользователь на пустом каталоге', () => {
  it('без доступа, избранного и курса; тариф и способы оплаты по умолчанию', async () => {
    const body = await bootstrap();
    expect(body.access).toEqual({ state: 'inactive', until: null, trial: null });
    expect(body.favorites).toEqual({
      products: 0,
      suppliers: 0,
      total: 0,
      product_ids: [],
      supplier_ids: [],
    });
    expect(body.catalog).toEqual({ version: 1, tiles: [], categories: [] });
    expect(body.fx).toBeNull();
    expect(body.payments).toEqual({
      plan: {
        title: 'Подписка {BRAND}',
        period_label: '/мес',
        price_rub: 49900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 30,
      },
      // Флаги оплаты по умолчанию выключены (миграция settings_and_admin, §20).
      methods: [],
      email_form_required: true,
    });
  });
});

describe('bootstrap: каталог, избранное, курс, триал', () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ids.women = await insertCategory('Женщинам', null, 1);
    ids.dresses = await insertCategory('Платья', ids.women, 2);
    ids.skirts = await insertCategory('Юбки', ids.women, 1);
    ids.hidden = await insertCategory('Скрытая', ids.women, 3, false);
    ids.newYear = await insertCategory('Новый Год', null, 0);
    ids.off = await insertCategory('Выключенная', null, 2, false);
    ids.offSub = await insertCategory('Под выключенной', ids.off, 0);

    await ctx.db
      .insertInto('tiles')
      .values([
        { title: 'Поставщики', target_type: 'suppliers', sort_order: 0 },
        {
          title: 'Женщинам',
          target_type: 'category',
          target_id: ids.women,
          image_key: 'test/product.png',
          sort_order: 1,
        },
        { title: 'Выключенная', target_type: 'category', target_id: ids.off, sort_order: 2 },
        { title: 'Акции', target_type: 'promo', sort_order: 3 },
      ])
      .execute();

    const [active, inactive] = await ctx.db
      .insertInto('suppliers')
      .values([{ name: '🔥 Модный Дом' }, { name: 'Выключенный', is_active: false }])
      .returning('id')
      .execute();
    ids.supplier = active?.id as string;
    ids.offSupplier = inactive?.id as string;

    const product = (title: string, extra: Record<string, unknown>) => ({
      title,
      price_rub: 150000,
      supplier_id: ids.supplier as string,
      category_id: ids.dresses as string,
      status: 'published' as const,
      ...extra,
    });
    const products = await ctx.db
      .insertInto('products')
      .values([
        product('Видимый', {}),
        product('Черновик', { status: 'draft' }),
        product('У выключенного поставщика', { supplier_id: ids.offSupplier }),
        product('В выключенной подкатегории', { category_id: ids.hidden }),
        product('В выключенной корневой', { category_id: ids.offSub }),
      ])
      .returning(['id', 'title'])
      .execute();
    for (const row of products) ids[row.title] = row.id;

    await sql`
      INSERT INTO fx_rates (date, source, base, quote, rate) VALUES
        ('2026-09-26', 'cbr', 'RUB', 'KZT', 5.24),
        ('2026-09-27', 'nbk', 'RUB', 'KZT', 5.30),
        ('2026-09-27', 'cbr', 'RUB', 'KZT', 5.25)
    `.execute(ctx.db);
    await ctx.db.updateTable('app_settings').set({ kzt_markup_percent: '13' }).execute();
  });

  it('дерево: только активные категории в порядке sort_order', async () => {
    const { catalog } = await bootstrap();
    // Версию поднимает триггер БД на каждую транзакцию с правкой каталога (§6.4).
    const settings = await ctx.db
      .selectFrom('app_settings')
      .select('catalog_version')
      .executeTakeFirstOrThrow();
    expect(catalog.version).toBe(settings.catalog_version);
    expect(catalog.version).toBeGreaterThan(1);
    expect(catalog.categories).toEqual([
      { id: ids.newYear, title: 'Новый Год', children: [] },
      {
        id: ids.women,
        title: 'Женщинам',
        children: [
          { id: ids.skirts, title: 'Юбки' },
          { id: ids.dresses, title: 'Платья' },
        ],
      },
    ]);
  });

  it('плитки: порядок, подписанные URL пресета tile, плитка на выключенную категорию скрыта', async () => {
    const { catalog } = await bootstrap();
    expect(catalog.tiles.map((tile) => tile.title)).toEqual(['Поставщики', 'Женщинам', 'Акции']);
    expect(catalog.tiles.map((tile) => tile.target)).toEqual([
      { type: 'suppliers' },
      { type: 'category', category_id: ids.women },
      { type: 'promo' },
    ]);
    const signer = createImgproxySigner(TEST_IMGPROXY);
    expect(catalog.tiles[1]?.image).toEqual(signer.sources('test/product.png', 'tile'));
    expect(catalog.tiles[0]?.image).toBeNull();
  });

  it('курс: при равном времени получения ЦБ важнее Нацбанка, с наценкой 13%', async () => {
    const { fx } = await bootstrap();
    expect(fx).toEqual({ kzt_per_rub: 5.9325, date: '2026-09-27' });
  });

  it('курс: фолбэк Нацбанка, полученный позже ЦБ (ЦБ недоступен), — главный (§8.5)', async () => {
    await sql`
      UPDATE fx_rates SET fetched_at = now() + interval '1 hour'
      WHERE source = 'nbk' AND date = '2026-09-27'
    `.execute(ctx.db);
    try {
      const { fx } = await bootstrap();
      expect(fx).toEqual({ kzt_per_rub: 5.989, date: '2026-09-27' });
    } finally {
      // Назад к общему времени вставки: остальные тесты видят исходный набор.
      await sql`
        UPDATE fx_rates SET fetched_at = (
          SELECT fetched_at FROM fx_rates WHERE source = 'cbr' AND date = '2026-09-27'
        ) WHERE source = 'nbk'
      `.execute(ctx.db);
    }
  });

  it('избранное: только видимые товары; поставщики — только с доступом', async () => {
    const tgUser = randomTelegramUser();
    const { user } = await bootstrap(tgUser);
    const productIds = [
      ids.Видимый,
      ids.Черновик,
      ids['У выключенного поставщика'],
      ids['В выключенной подкатегории'],
      ids['В выключенной корневой'],
    ] as string[];
    await ctx.db
      .insertInto('favorite_products')
      .values(productIds.map((target_id) => ({ user_id: user.id, target_id })))
      .execute();
    await ctx.db
      .insertInto('favorite_suppliers')
      .values([
        { user_id: user.id, target_id: ids.supplier as string },
        { user_id: user.id, target_id: ids.offSupplier as string },
      ])
      .execute();

    const withoutAccess = await bootstrap(tgUser);
    expect(withoutAccess.access.state).toBe('inactive');
    expect(withoutAccess.favorites).toEqual({
      products: 1,
      suppliers: 0,
      total: 1,
      product_ids: [ids.Видимый],
      supplier_ids: [],
    });

    // Триал со вчерашнего дня на 30 дней (§8.1).
    await sql`
      UPDATE users SET trial_started_at = now() - interval '1 day',
        trial_ends_at = now() + interval '29 days'
      WHERE id = ${user.id}
    `.execute(ctx.db);
    const withAccess = await bootstrap(tgUser);
    expect(withAccess.access.state).toBe('trial');
    expect(withAccess.access.until).toBe(withAccess.access.trial?.ends_at);
    expect(withAccess.favorites).toEqual({
      products: 1,
      suppliers: 1,
      total: 2,
      product_ids: [ids.Видимый],
      supplier_ids: [ids.supplier],
    });
  });
});
