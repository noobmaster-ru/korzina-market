import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FaqAnswerBlock } from '../src/index.ts';
import { createMigrator, migrateToLatest } from '../src/migrate.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// 20260929100000_brand_tema на данных, как на staging: сиды записаны до решения о бренде
// (плейсхолдеры `{BRAND…}`, фраза о конкурсах), часть текстов админ уже поправил.

const BEFORE = '20260928110000_image_checks_is_true';

const CONTESTS =
  'Продлевая подписку, Вы сохраняете доступ к ежедневным обновлениям, интересным конкурсам и возможность выиграть ценные призы.';

describe('миграция 20260929100000_brand_tema', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase({ migrate: false });
    const moved = await createMigrator(testDb.db).migrateTo(BEFORE);
    expect(moved.error).toBeUndefined();

    const faq = (question: string, blocks: FaqAnswerBlock[], sortOrder: number) =>
      sql`
        INSERT INTO faq_items (question, answer_blocks, sort_order)
        VALUES (${question}, ${JSON.stringify(blocks)}::jsonb, ${sortOrder})
      `.execute(testDb.db);
    await faq(
      'Как оформить заказ?',
      [
        { type: 'paragraph', text: '{BRAND} — это каталог поставщиков, а не интернет-магазин.' },
        { type: 'bullets', items: ['Откройте пост поставщика.', 'Команда {BRAND} на связи.'] },
      ],
      0,
    );
    await faq(
      'Подписка оплачивается один раз или каждый месяц?',
      [
        { type: 'paragraph', text: 'Подписка в {BRAND_PREP} является ежемесячной.' },
        { type: 'paragraph', text: CONTESTS },
      ],
      1,
    );
    await faq(
      'Безопасно ли заказывать через {BRAND_ACC}?',
      [{ type: 'paragraph', text: 'Проверяем поставщиков.' }],
      2,
    );
    // Админ уже переписал пункт: без плейсхолдеров и со своей фразой — миграция его не трогает.
    await faq(
      'Свой вопрос',
      [{ type: 'paragraph', text: 'Продлевая подписку, Вы участвуете в конкурсах.' }],
      3,
    );
    await migrateToLatest(testDb.db);
  });

  afterAll(async () => {
    await testDb?.destroy();
  });

  it('тариф — «Подписка Корзина»', async () => {
    const plans = await testDb.db.selectFrom('plans').select('title').execute();
    expect(plans).toEqual([{ title: 'Подписка Корзина' }]);
  });

  it('FAQ: формы бренда в вопросах, абзацах и списках; без фразы о конкурсах', async () => {
    const rows = await testDb.db
      .selectFrom('faq_items')
      .select(['question', 'answer_blocks'])
      .orderBy('sort_order')
      .execute();
    expect(rows).toEqual([
      {
        question: 'Как оформить заказ?',
        answer_blocks: [
          { type: 'paragraph', text: 'Корзина — это каталог поставщиков, а не интернет-магазин.' },
          { type: 'bullets', items: ['Откройте пост поставщика.', 'Команда Корзина на связи.'] },
        ],
      },
      {
        question: 'Подписка оплачивается один раз или каждый месяц?',
        answer_blocks: [
          { type: 'paragraph', text: 'Подписка в Корзине является ежемесячной.' },
          {
            type: 'paragraph',
            text: 'Продлевая подписку, Вы сохраняете доступ к ежедневным обновлениям.',
          },
        ],
      },
      {
        question: 'Безопасно ли заказывать через Корзину?',
        answer_blocks: [{ type: 'paragraph', text: 'Проверяем поставщиков.' }],
      },
      {
        question: 'Свой вопрос',
        answer_blocks: [
          { type: 'paragraph', text: 'Продлевая подписку, Вы участвуете в конкурсах.' },
        ],
      },
    ]);
  });
});
