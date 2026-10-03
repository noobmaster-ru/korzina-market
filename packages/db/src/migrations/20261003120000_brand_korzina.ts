import { type Kysely, type RawBuilder, sql } from 'kysely';

// PLAN §19 п. 63: новый бренд «Корзина». Меняем только отдельные слова бренда;
// старые документы, согласия, платежи и отправленные сообщения сохраняют историю.
const VERSION = '2026-10-03.korzina';
const FORMS = [
  ['ТЕМА', 'Корзина'],
  ['ТЕМЫ', 'Корзины'],
  ['ТЕМЕ', 'Корзине'],
  ['ТЕМУ', 'Корзину'],
  ['ТЕМОЙ', 'Корзиной'],
] as const;

function withBrand(value: RawBuilder<unknown>): RawBuilder<unknown> {
  let expression = value;
  for (const [before, after] of FORMS) {
    expression = sql`regexp_replace(${expression}, ${`\\m${before}\\M`}, ${after}, 'g')`;
  }
  return expression;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  const title = withBrand(sql.ref('title'));
  await sql`UPDATE plans SET title = ${title} WHERE title IS DISTINCT FROM ${title}`.execute(db);
  const question = withBrand(sql.ref('question'));
  const blocks = withBrand(sql`answer_blocks::text`);
  await sql`
    UPDATE faq_items SET question = ${question}, answer_blocks = ${blocks}::jsonb
    WHERE question IS DISTINCT FROM ${question} OR answer_blocks IS DISTINCT FROM ${blocks}::jsonb
  `.execute(db);
  const body = withBrand(sql.ref('body'));
  await sql`
    UPDATE bot_texts SET body = ${body}, updated_at = now()
    WHERE body IS DISTINCT FROM ${body}
  `.execute(db);

  const documents = await sql<{ type: string; title: string; body: string }>`
    SELECT DISTINCT ON (type) type, title, body FROM legal_documents
    WHERE effective_from <= now() ORDER BY type, effective_from DESC, id DESC
  `.execute(db);
  for (const document of documents.rows) {
    await sql`
      INSERT INTO legal_documents (type, version, title, body, effective_from)
      VALUES (${document.type}, ${VERSION}, ${withBrand(sql`${document.title}`)},
        ${withBrand(sql`${document.body}`)}, now())
      ON CONFLICT (type, version) DO NOTHING
    `.execute(db);
  }
}

export async function down(): Promise<void> {
  // Название не откатываем: тексты могли изменить в админке, новые редакции уже приняты.
  // Старый код совместим с названием тарифа/FAQ и документами нового бренда.
}
