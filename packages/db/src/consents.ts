import { sql } from 'kysely';
import type { Database } from './client.ts';
import type { ConsentType, LegalDocumentType } from './enums.ts';

// Данные для чека и согласия перед первой оплатой (PLAN §8.3 п. 1, [закон]): email и согласия
// на действующие версии документов. Нужны API (шторка оплаты, `email_form_required`, запись
// формы) и боту (кнопка «Оплата РФ картой»: B5 или B4a). Лежит в @tema/db, потому что им
// пользуются оба.

/** Какую версию какого документа подтверждает согласие. */
export const CONSENT_DOCUMENTS = {
  offer: 'offer',
  autopay: 'autopay_terms',
  pd_processing: 'pd_consent',
} as const satisfies Record<ConsentType, LegalDocumentType>;

export interface CurrentDocument {
  readonly id: string;
  readonly type: LegalDocumentType;
  readonly version: string;
  readonly title: string;
  readonly sha256: string;
}

/** Действующие версии: у каждого типа — последняя с `effective_from <= now()`. */
export async function loadCurrentDocuments(
  db: Database,
): Promise<ReadonlyMap<LegalDocumentType, CurrentDocument>> {
  const rows = await db
    .selectFrom('legal_documents')
    .select(['id', 'type', 'version', 'title', 'sha256'])
    .distinctOn('type')
    .where('effective_from', '<=', sql<Date>`now()`)
    .orderBy('type')
    .orderBy('effective_from', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return new Map(rows.map((row) => [row.type, row]));
}

/**
 * Каких согласий на действующие версии документов у пользователя нет. Новая версия оферты —
 * согласие нужно заново: форма появится перед следующей первой оплатой.
 */
export async function missingConsents(db: Database, userId: string): Promise<ConsentType[]> {
  const documents = await loadCurrentDocuments(db);
  const given = await db
    .selectFrom('consents')
    .select(['type', 'document_id'])
    .distinct()
    .where('user_id', '=', userId)
    .execute();
  const has = new Set(given.map((row) => `${row.type}:${row.document_id}`));
  return (Object.keys(CONSENT_DOCUMENTS) as ConsentType[]).filter((type) => {
    const document = documents.get(CONSENT_DOCUMENTS[type]);
    return document === undefined || !has.has(`${type}:${document.id}`);
  });
}

/** Данные для чека есть: email и все согласия (§8.3 п. 1). Нет — шаг формы (B4a). */
export async function checkoutDataReady(db: Database, userId: string): Promise<boolean> {
  const user = await db
    .selectFrom('users')
    .select('email')
    .where('id', '=', userId)
    .executeTakeFirst();
  if (user?.email == null) return false;
  return (await missingConsents(db, userId)).length === 0;
}
