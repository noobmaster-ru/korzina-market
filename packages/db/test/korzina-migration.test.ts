import { type Kysely, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMigrator } from '../src/migrate.ts';
import { up } from '../src/migrations/20261003120000_brand_korzina.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

describe('переименование существующей БД в Корзину', () => {
  let testDb: TestDatabase;
  let history: unknown[];
  beforeAll(async () => {
    testDb = await createTestDatabase({ migrate: false });
    const result = await createMigrator(testDb.db).migrateTo('20261001110000_card_only');
    expect(result.error).toBeUndefined();
    await sql`UPDATE plans SET title = 'Подписка ТЕМА — специальный тариф'`.execute(testDb.db);
    await sql`INSERT INTO bot_texts (key, body) VALUES ('b6', 'ТЕМА, ТЕМЫ, ТЕМЕ, ТЕМУ, ТЕМОЙ. СИСТЕМЫ ТЕМАТИКА')`.execute(
      testDb.db,
    );
    await sql`INSERT INTO faq_items (question, answer_blocks, sort_order)
      VALUES ('Заказ через ТЕМУ?', '[{"type":"paragraph","text":"В ТЕМЕ. Свой текст СИСТЕМЫ."}]'::jsonb, 0)`.execute(
      testDb.db,
    );
    history = await testDb.db.selectFrom('legal_documents').selectAll().orderBy('id').execute();
    expect(
      (await createMigrator(testDb.db).migrateTo('20261003120000_brand_korzina')).error,
    ).toBeUndefined();
  });
  afterAll(async () => {
    await testDb?.destroy();
  });

  it('сохраняет собственные тексты и меняет только отдельные слова бренда', async () => {
    expect(
      (await testDb.db.selectFrom('plans').select('title').executeTakeFirstOrThrow()).title,
    ).toBe('Подписка Корзина — специальный тариф');
    expect(
      (await testDb.db.selectFrom('bot_texts').select('body').executeTakeFirstOrThrow()).body,
    ).toBe('Корзина, Корзины, Корзине, Корзину, Корзиной. СИСТЕМЫ ТЕМАТИКА');
    expect(
      await testDb.db.selectFrom('faq_items').select(['question', 'answer_blocks']).execute(),
    ).toEqual([
      {
        question: 'Заказ через Корзину?',
        answer_blocks: [{ type: 'paragraph', text: 'В Корзине. Свой текст СИСТЕМЫ.' }],
      },
    ]);
  });
  it('публикует новые документы, сохраняя все старые строки и хеши', async () => {
    const old = await testDb.db
      .selectFrom('legal_documents')
      .selectAll()
      .where('version', '!=', '2026-10-03.korzina')
      .orderBy('id')
      .execute();
    expect(old).toEqual(history);
    const current = await testDb.db
      .selectFrom('legal_documents')
      .selectAll()
      .where('version', '=', '2026-10-03.korzina')
      .execute();
    expect(current).toHaveLength(4);
    for (const row of current) {
      expect(row.body).toContain('Корзина');
      expect(row.body).not.toMatch(/ТЕМА|ТЕМЫ|ТЕМЕ|ТЕМУ/);
    }
  });
  it('повтор не дублирует редакции и не переписывает уже обновлённые тексты', async () => {
    const before = await testDb.db.selectFrom('bot_texts').selectAll().execute();
    await up(testDb.db as unknown as Kysely<unknown>);
    expect(await testDb.db.selectFrom('bot_texts').selectAll().execute()).toEqual(before);
    expect(
      await testDb.db
        .selectFrom('legal_documents')
        .select('id')
        .where('version', '=', '2026-10-03.korzina')
        .execute(),
    ).toHaveLength(4);
  });
});
