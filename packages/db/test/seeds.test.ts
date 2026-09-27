import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Database, FaqAnswerBlock } from '../src/index.ts';
import {
  SEED_FAQ,
  SEED_PLAN,
  SEED_ROOT_CATEGORIES,
  SEED_SETTINGS,
  SEED_SUBCATEGORIES,
  SEED_TILES,
  seedCatalog,
} from '../src/seeds/catalog.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Сиды этапа 1.7 (PLAN §9, §11; TEXTS.md раздел 2) на одноразовой БД: состав и порядок,
// идемпотентность, правки из админки не затираются, тексты 1 в 1 с TEXTS.md.

const TEXTS = readFileSync(new URL('../../../TEXTS.md', import.meta.url), 'utf8');

const TILE_TITLES = [
  'Поставщики',
  'Акции',
  'Новый Год',
  'Женщинам',
  'Мужчинам',
  'Одежда для детей',
  'Обувь',
  'Сумки',
  'Головные уборы',
  'Текстиль',
  'Аксессуары',
  'Игрушки',
  'Товары для дома',
  'Косметика и парфюмерия',
  'Канцтовары',
];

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
  await sql`TRUNCATE tiles, categories, faq_items CASCADE`.execute(db);
});

const tiles = () =>
  db
    .selectFrom('tiles')
    .leftJoin('categories', 'categories.id', 'tiles.target_id')
    .select([
      'tiles.id',
      'tiles.title',
      'tiles.target_type',
      'tiles.image_key',
      'tiles.sort_order',
      'categories.title as target_title',
      'categories.parent_id as target_parent_id',
    ])
    .orderBy('tiles.sort_order')
    .execute();

const categories = () =>
  db
    .selectFrom('categories')
    .select(['id', 'parent_id', 'title', 'sort_order', 'image_key', 'is_active'])
    .orderBy('parent_id', (ob) => ob.nullsFirst())
    .orderBy('sort_order')
    .execute();

const faq = () =>
  db
    .selectFrom('faq_items')
    .select(['id', 'question', 'answer_blocks', 'sort_order', 'is_active'])
    .orderBy('sort_order')
    .execute();

const catalogVersion = async () =>
  (await db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
    .catalog_version;

describe('seedCatalog: состав и порядок', () => {
  it('в свежей БД пишет каталог и FAQ; тариф и настройки уже созданы миграцией', async () => {
    expect(await seedCatalog(db)).toEqual({
      plan: 'kept',
      settings: 'kept',
      catalog: 'inserted',
      faq: 'inserted',
    });
  });

  it('15 плиток в порядке TEXTS.md: «Поставщики», «Акции», дальше корневые категории', async () => {
    await seedCatalog(db);
    const rows = await tiles();

    expect(rows.map((row) => row.title)).toEqual(TILE_TITLES);
    expect(rows.map((row) => row.sort_order)).toEqual(TILE_TITLES.map((_, index) => index));
    expect(rows.every((row) => row.image_key === null)).toBe(true);
    expect(rows.slice(0, 2)).toMatchObject([
      { title: 'Поставщики', target_type: 'suppliers', target_title: null },
      { title: 'Акции', target_type: 'promo', target_title: null },
    ]);
    for (const row of rows.slice(2)) {
      // Плитка ведёт на корневую категорию с тем же названием.
      expect(row).toMatchObject({
        target_type: 'category',
        target_title: row.title,
        target_parent_id: null,
      });
    }
  });

  it('13 корневых категорий в порядке плиток и пример подкатегорий «Женщинам»', async () => {
    await seedCatalog(db);
    const rows = await categories();
    const roots = rows.filter((row) => row.parent_id === null);

    expect(roots.map((row) => row.title)).toEqual(TILE_TITLES.slice(2));
    expect(roots.map((row) => row.sort_order)).toEqual(roots.map((_, index) => index));
    expect(rows.every((row) => row.is_active && row.image_key === null)).toBe(true);

    const women = roots.find((row) => row.title === 'Женщинам');
    const children = rows.filter((row) => row.parent_id !== null);
    expect(children.every((row) => row.parent_id === women?.id)).toBe(true);
    expect(children.map((row) => row.title)).toEqual([
      'Блузки и рубашки',
      'Большие размеры',
      'Нижнее белье',
      'Платья',
      'Пляжная одежда',
      'Футболки и топы',
    ]);
    expect(children.map((row) => row.sort_order)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('FAQ приложения: 8 пунктов, абзацы и маркированный список [9306–9313]', async () => {
    await seedCatalog(db);
    const rows = await faq();

    expect(rows.map((row) => row.question)).toEqual([
      'Как оформить заказ?',
      'В MAX у некоторых поставщиков указана ссылка на Telegram. Как сделать заказ?',
      'Подписка оплачивается один раз или каждый месяц?',
      'Почему доставка платная?',
      'Можно ли оформить возврат?',
      'Кто принимает оплату за заказ?',
      'Почему поставщик не отвечает сразу?',
      'Безопасно ли заказывать через {BRAND_ACC}?',
    ]);
    expect(rows.map((row) => row.sort_order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rows.every((row) => row.is_active)).toBe(true);
    // jsonb читается массивом блоков, а не строкой.
    expect(rows.map((row) => row.answer_blocks.map((block) => block.type))).toEqual([
      ['paragraph', 'bullets', 'paragraph'],
      ['paragraph', 'paragraph', 'paragraph'],
      ['paragraph', 'paragraph'],
      ['paragraph', 'paragraph'],
      ['paragraph', 'paragraph', 'paragraph'],
      ['paragraph', 'paragraph'],
      ['paragraph', 'paragraph'],
      ['paragraph', 'paragraph'],
    ]);
    expect(rows[0]?.answer_blocks[1]).toEqual({
      type: 'bullets',
      items: [
        'Откройте пост поставщика.',
        'Перейдите по ссылке в посте.',
        'Изучите ассортимент и условия.',
        'Свяжитесь с поставщиком напрямую.',
        'Согласуйте заказ, доставку и оплату.',
      ],
    });
    // «✔» — внутри абзаца, как на 9310, а не отдельным списком.
    expect(rows[4]?.answer_blocks[1]).toEqual({
      type: 'paragraph',
      text: 'Перед оплатой обязательно уточняйте: ✔ возможность возврата; ✔ сроки возврата; ✔ условия обмена товара.',
    });
  });

  it('тариф и настройки сида совпадают со строками миграции', async () => {
    const plan = await db
      .selectFrom('plans')
      .select(['title', 'period_label', 'price_rub', 'price_xtr', 'trial_days', 'period_days'])
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    expect(plan).toEqual(SEED_PLAN);

    const settings = await db
      .selectFrom('app_settings')
      .select([
        'yookassa_enabled_in_bot',
        'yookassa_enabled_in_miniapp',
        'stars_enabled',
        'kzt_markup_percent',
        'duplicate_policy',
        'rate_limit_per_min',
        'search_rate_limit_per_min',
        'faq_delay_s',
      ])
      .executeTakeFirstOrThrow();
    // numeric читается строкой (client.ts).
    expect({ ...settings, kzt_markup_percent: Number(settings.kzt_markup_percent) }).toEqual(
      SEED_SETTINGS,
    );
  });
});

describe('seedCatalog: идемпотентность', () => {
  it('повторный запуск ничего не пишет и не поднимает версию каталога', async () => {
    const before = await catalogVersion();
    await seedCatalog(db);
    const afterFirst = await catalogVersion();
    // Вся запись — одна транзакция: версия каталога поднялась ровно на 1 (§6.4).
    expect(afterFirst).toBe(before + 1);
    const snapshot = { tiles: await tiles(), categories: await categories(), faq: await faq() };

    expect(await seedCatalog(db)).toEqual({
      plan: 'kept',
      settings: 'kept',
      catalog: 'kept',
      faq: 'kept',
    });
    expect({ tiles: await tiles(), categories: await categories(), faq: await faq() }).toEqual(
      snapshot,
    );
    expect(await catalogVersion()).toBe(afterFirst);
  });

  it('правки из админки не затираются: переименованное и удалённое не возвращается', async () => {
    await seedCatalog(db);
    await db.updateTable('tiles').set({ title: 'Скидки' }).where('title', '=', 'Акции').execute();
    await db.deleteFrom('faq_items').where('sort_order', '=', 1).execute();

    await seedCatalog(db);
    const titles = (await tiles()).map((row) => row.title);
    expect(titles).toHaveLength(15);
    expect(titles).toContain('Скидки');
    expect(titles).not.toContain('Акции');
    expect(await faq()).toHaveLength(7);
  });

  it('разделы независимы: при заполненном каталоге пустой FAQ всё равно пишется', async () => {
    await seedCatalog(db);
    await sql`TRUNCATE faq_items`.execute(db);

    expect(await seedCatalog(db)).toMatchObject({ catalog: 'kept', faq: 'inserted' });
    expect(await faq()).toHaveLength(8);
  });

  it('есть хоть одна категория, заведённая вручную, — дерево и плитки не трогаются', async () => {
    await db.insertInto('categories').values({ title: 'Своя' }).execute();

    expect((await seedCatalog(db)).catalog).toBe('kept');
    expect(await tiles()).toEqual([]);
    expect((await categories()).map((row) => row.title)).toEqual(['Своя']);
  });

  it('параллельные запуски не дублируют разделы', async () => {
    const results = await Promise.all([seedCatalog(db), seedCatalog(db), seedCatalog(db)]);

    expect(results.filter((result) => result.catalog === 'inserted')).toHaveLength(1);
    expect(results.filter((result) => result.faq === 'inserted')).toHaveLength(1);
    expect(await tiles()).toHaveLength(15);
    expect(await categories()).toHaveLength(13 + 6);
    expect(await faq()).toHaveLength(8);
  });

  it('пустые plans и app_settings восстанавливаются значениями по умолчанию', async () => {
    const scratch = await createTestDatabase();
    try {
      await sql`DELETE FROM plans`.execute(scratch.db);
      await sql`DELETE FROM app_settings`.execute(scratch.db);

      expect(await seedCatalog(scratch.db)).toMatchObject({
        plan: 'inserted',
        settings: 'inserted',
      });
      expect(
        await scratch.db
          .selectFrom('plans')
          .select(['title', 'price_rub', 'price_xtr', 'trial_days', 'period_days', 'is_active'])
          .execute(),
      ).toEqual([
        {
          title: 'Подписка {BRAND}',
          price_rub: 49_900,
          price_xtr: 299,
          trial_days: 30,
          period_days: 30,
          is_active: true,
        },
      ]);
      expect(
        await scratch.db
          .selectFrom('app_settings')
          .select(['kzt_markup_percent', 'duplicate_policy', 'faq_delay_s', 'stars_enabled'])
          .execute(),
      ).toEqual([
        {
          kzt_markup_percent: '0.00',
          duplicate_policy: 'refund',
          faq_delay_s: 660,
          stars_enabled: false,
        },
      ]);

      // Тариф выключен админом, но строка есть — сид не создаёт второй.
      await scratch.db.updateTable('plans').set({ is_active: false }).execute();
      expect((await seedCatalog(scratch.db)).plan).toBe('kept');
      expect(await scratch.db.selectFrom('plans').select('id').execute()).toHaveLength(1);
    } finally {
      await scratch.destroy();
    }
  });
});

describe('контент сидов 1 в 1 с TEXTS.md', () => {
  it('плитки — строка «Плитки (9294, 9297)»', () => {
    expect(TEXTS).toContain(SEED_TILES.map((tile) => tile.title).join(' · '));
    expect(SEED_ROOT_CATEGORIES).toEqual(TILE_TITLES.slice(2));
  });

  it('подкатегории — пример из «Категория (9298, 9299)»', () => {
    for (const [parent, titles] of Object.entries(SEED_SUBCATEGORIES)) {
      expect(SEED_ROOT_CATEGORIES).toContain(parent);
      expect(TEXTS).toContain(titles.join(', '));
    }
  });

  it('каждый вопрос, абзац и пункт списка FAQ есть в «FAQ приложения (9306–9313)»', () => {
    const section = TEXTS.slice(
      TEXTS.indexOf('### FAQ приложения'),
      TEXTS.indexOf('### Тексты, которых нет у конкурента'),
    );
    // В сидах бренд конкурента заменён плейсхолдерами (TEXTS.md «Плейсхолдеры», §19 п. 25):
    // для сверки с текстами конкурента подставляем его формы обратно.
    const competitor = (text: string) =>
      text
        .replaceAll('{BRAND_PREP}', 'БАЗЕ')
        .replaceAll('{BRAND_ACC}', 'БАЗУ')
        .replaceAll('{BRAND}', 'БАЗА');
    const texts = (block: FaqAnswerBlock) =>
      block.type === 'paragraph' ? [block.text] : block.items;
    for (const item of SEED_FAQ) {
      expect(section).toContain(`**${competitor(item.question)}**`);
      for (const text of item.answer_blocks.flatMap(texts)) {
        expect(section).toContain(competitor(text));
      }
    }
  });

  it('бренда конкурента в сидах нет — только плейсхолдеры {BRAND…} из TEXTS.md', () => {
    const json = JSON.stringify(SEED_FAQ);
    expect(json).not.toMatch(/БАЗ[АЕУЫ]|BAZA/);
    // Каждый плейсхолдер бренда описан в таблице «Плейсхолдеры».
    const start = TEXTS.indexOf('## Плейсхолдеры');
    const table = TEXTS.slice(start, TEXTS.indexOf('\n## ', start));
    const used = new Set(json.match(/\{BRAND[A-Z_]*\}/g));
    expect([...used].sort()).toEqual(['{BRAND_ACC}', '{BRAND_PREP}', '{BRAND}']);
    for (const placeholder of used) expect(table).toContain(`| \`${placeholder}\` |`);
  });
});
