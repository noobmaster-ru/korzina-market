import { type Kysely, sql } from 'kysely';

// Решение заказчика 01.10.2026 (PLAN §19 п. 60): оплата только банковской картой.
// Старые редакции и согласия сохраняются; действующие документы получают новую редакцию.
const VERSION = '2026-10-01.card-only';

function cardOnlyBody(body: string, type: string): string {
  let text = body
    .replace(/^1\.8\. Звёзды[^\n]*\n/m, '')
    .replace(/^- звёздами[^\n]*\n/m, '')
    .replace(' или 299 звёзд за 30 дней при оплате звёздами', '')
    .replace(/^4\.4\. Оплата звёздами[^\n]*\n/m, '')
    .replace(', а для Подписки, оплаченной звёздами, — также в Telegram', '')
    .replace(/, звёзды — на счёт Telegram Пользователя\. Звёзды Telegram[^\n]*/, '.')
    .replace(
      'Разделы 1–5 относятся к оплате через платёжный сервис ЮKassa; Подпиской, оплаченной звёздами Telegram, управляет Telegram (раздел 6).',
      'Оплата производится через платёжный сервис ЮKassa.',
    )
    .replace(/## 6\. Подписка, оплаченная звёздами Telegram[\s\S]*?(?=## 7\. Контакты)/, '')
    .replace('## 7. Контакты', '## 6. Контакты')
    .replace(', приём оплаты звёздами (раздел 6)', '')
    .replace(' и принимать оплату звёздами', '')
    .replace(' и приёма оплаты звёздами', '');
  if (type === 'offer') {
    text = text.replace(/^4\.([5-8])\./gm, (_, n: string) => `4.${Number(n) - 1}.`);
  }
  if (/зв[её]зд|Telegram Stars|\bXTR\b|⭐/i.test(text)) {
    throw new Error(`Не удалось убрать Stars из документа ${type}`);
  }
  return text;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`UPDATE app_settings SET stars_enabled = false, updated_at = now()`.execute(db);
  const documents = await sql<{ type: string; title: string; body: string }>`
    SELECT DISTINCT ON (type) type, title, body FROM legal_documents
    WHERE effective_from <= now() ORDER BY type, effective_from DESC, id DESC
  `.execute(db);
  for (const document of documents.rows) {
    await sql`
      INSERT INTO legal_documents (type, version, title, body, effective_from)
      VALUES (${document.type}, ${VERSION}, ${document.title}, ${cardOnlyBody(document.body, document.type)}, now())
    `.execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE legal_documents DISABLE TRIGGER legal_documents_append_only`.execute(db);
  await sql`DELETE FROM legal_documents WHERE version = ${VERSION}`.execute(db);
  await sql`ALTER TABLE legal_documents ENABLE TRIGGER legal_documents_append_only`.execute(db);
  // Stars остаётся выключенным: откат миграции сам по себе не включает способ оплаты.
}
