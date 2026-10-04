import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkoutDataReady, loadCurrentDocuments, missingConsents } from '../src/consents.ts';
import {
  CONSENT_CHANNELS,
  CONSENT_TYPES,
  LEGAL_DOCUMENT_TYPES,
  REVOCATION_CHANNELS,
  REVOCATION_REASONS,
} from '../src/enums.ts';
import type { Database } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Документы, согласия, отказы и журнал вебхуков (PLAN §8.3 п. 1, п. 6; §9; этап 5.2,
// миграция 20260929160000_billing_consents).

const CHECK_VIOLATION = { code: '23514' };
const APPEND_ONLY = { code: '42501' };
const HASH = 'a'.repeat(64);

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
  await sql`TRUNCATE users CASCADE`.execute(db);
});

async function insertUser(email: string | null = null): Promise<string> {
  const row = await db
    .insertInto('users')
    .values({ email })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function consent(userId: string, type: (typeof CONSENT_TYPES)[number], documentId: string) {
  await db
    .insertInto('consents')
    .values({
      user_id: userId,
      type,
      document_id: documentId,
      text_sha256: HASH,
      channel: 'miniapp',
    })
    .execute();
}

describe('legal_documents', () => {
  it('действует редакция Корзины всех четырёх документов, прежние редакции сохранены; sha256 — от текста', async () => {
    const documents = await loadCurrentDocuments(db);
    expect([...documents.keys()].sort()).toEqual([...LEGAL_DOCUMENT_TYPES].sort());
    for (const document of documents.values()) {
      expect(document.version).toBe('2026-10-04.paid-access');
    }
    const currentBodies = await db
      .selectFrom('legal_documents')
      .select('body')
      .where('version', '=', '2026-10-04.paid-access')
      .execute();
    expect(currentBodies).toHaveLength(4);
    for (const document of currentBodies) {
      expect(document.body).not.toMatch(/зв[её]зд|Telegram Stars|\bXTR\b|⭐/i);
    }
    const offers = await db
      .selectFrom('legal_documents')
      .select(['body', 'sha256', 'version'])
      .where('type', '=', 'offer')
      .orderBy('effective_from')
      .orderBy('id')
      .execute();
    expect(offers.map((offer) => offer.version)).toEqual([
      'draft-2026-09-29',
      '2026-09-29',
      '2026-09-29.2',
      '2026-10-01.card-only',
      '2026-10-03.korzina',
      '2026-10-04.paid-access',
    ]);
    for (const offer of offers) {
      expect(offer.sha256).toBe(createHash('sha256').update(offer.body, 'utf8').digest('hex'));
    }
    // Подписи галочек формы оплаты (`CHECKOUT_CONSENT_TEXTS`) — те же, что в тексте документов.
    expect(offers.at(-1)?.body).toContain(
      '«Принимаю условия публичной оферты и соглашаюсь на ежемесячное автоматическое списание оплаты подписки по условиям автоплатежей»',
    );

    const inserted = await db
      .insertInto('legal_documents')
      .values({
        type: 'privacy',
        version: 'v-hash',
        title: 'Политика',
        body: 'Текст «с кавычками»',
        effective_from: new Date('2030-01-01T00:00:00Z'),
        sha256: 'подмена',
      } as never)
      .returning('sha256')
      .executeTakeFirstOrThrow();
    expect(inserted.sha256).toBe(
      createHash('sha256').update('Текст «с кавычками»', 'utf8').digest('hex'),
    );
  });

  it('действующие редакции — реквизиты ИП и хостинг-провайдер, без заглушек и номера квартиры (§19 п. 54)', async () => {
    const current = [...(await loadCurrentDocuments(db)).values()];
    const rows = await db
      .selectFrom('legal_documents')
      .select(['type', 'body'])
      .where(
        'id',
        'in',
        current.map((document) => document.id),
      )
      .execute();
    const body = new Map(rows.map((row) => [row.type, row.body]));
    expect(body.size).toBe(LEGAL_DOCUMENT_TYPES.length);
    for (const [type, text] of body) {
      expect(text, type).toMatch(/Козлов(а|у)? Арт[её]м(а|у)? Андреевич(а|у)?/);
      expect(text, type).toContain('kirillandreevickozlov@yandex.ru');
      expect(text, type).not.toMatch(/\[●\]|\[наименование|юридическ(ое|ого) лиц|уточнить/i);
      // Адрес — без номера квартиры (решение заказчика 29.09.2026).
      expect(text, type).not.toMatch(/кв\.?\s*25/);
    }
    for (const type of ['offer', 'privacy', 'pd_consent'] as const) {
      expect(body.get(type), type).toContain('ИНН 760401197136, ОГРНИП 321762700015435');
      expect(body.get(type), type).toContain('150014, г. Ярославль, пр-кт Толбухина, д. 19/74');
    }
    for (const type of ['privacy', 'pd_consent'] as const) {
      expect(body.get(type), type).toContain(
        'хостинг-провайдер Оператора ООО «ТАЙМВЭБ.КЛАУД» (Timeweb Cloud, ИНН 7810945525)',
      );
    }
  });

  it('только добавление: правка и удаление запрещены; тип — из src/enums.ts', async () => {
    await expect(
      db
        .updateTable('legal_documents')
        .set({ body: 'другое' })
        .where('type', '=', 'offer')
        .execute(),
    ).rejects.toMatchObject(APPEND_ONLY);
    await expect(
      db.deleteFrom('legal_documents').where('type', '=', 'offer').execute(),
    ).rejects.toMatchObject(APPEND_ONLY);
    await expect(
      db
        .insertInto('legal_documents')
        .values({
          type: 'rules' as never,
          version: 'x',
          title: 'x',
          body: 'x',
          effective_from: new Date(),
        })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('действует последняя версия, уже вступившая в силу', async () => {
    const before = (await loadCurrentDocuments(db)).get('pd_consent');
    await db
      .insertInto('legal_documents')
      .values({
        type: 'pd_consent',
        version: 'future',
        title: 'Согласие',
        body: 'Будущая версия',
        effective_from: new Date('2099-01-01T00:00:00Z'),
      })
      .execute();
    expect((await loadCurrentDocuments(db)).get('pd_consent')?.id).toBe(before?.id);
  });
});

describe('согласия', () => {
  it('CHECK-и: тип, канал, хэши; только добавление', async () => {
    const userId = await insertUser();
    const documents = await loadCurrentDocuments(db);
    const offerId = documents.get('offer')?.id ?? '';
    for (const type of CONSENT_TYPES) await consent(userId, type, offerId);
    for (const channel of CONSENT_CHANNELS) {
      await db
        .insertInto('consents')
        .values({
          user_id: userId,
          type: 'offer',
          document_id: offerId,
          text_sha256: HASH,
          channel,
        })
        .execute();
    }
    const bad = (values: Record<string, unknown>) =>
      db
        .insertInto('consents')
        .values({
          user_id: userId,
          type: 'offer',
          document_id: offerId,
          text_sha256: HASH,
          channel: 'miniapp',
          ...values,
        } as never)
        .execute();
    await expect(bad({ type: 'marketing' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(bad({ channel: 'email' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(bad({ text_sha256: 'short' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(bad({ launch_data_hash: 'ABC' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db.updateTable('consents').set({ channel: 'bot' }).where('user_id', '=', userId).execute(),
    ).rejects.toMatchObject(APPEND_ONLY);
  });

  it('missingConsents и checkoutDataReady: email и согласия на действующие версии', async () => {
    const userId = await insertUser();
    expect(await missingConsents(db, userId)).toEqual(['offer', 'autopay', 'pd_processing']);
    expect(await checkoutDataReady(db, userId)).toBe(false);

    const documents = await loadCurrentDocuments(db);
    await consent(userId, 'offer', documents.get('offer')?.id ?? '');
    await consent(userId, 'autopay', documents.get('autopay_terms')?.id ?? '');
    // Согласие на ПД — по другому документу не считается.
    await consent(userId, 'pd_processing', documents.get('privacy')?.id ?? '');
    expect(await missingConsents(db, userId)).toEqual(['pd_processing']);
    await consent(userId, 'pd_processing', documents.get('pd_consent')?.id ?? '');
    expect(await missingConsents(db, userId)).toEqual([]);
    // Согласия есть, email нет.
    expect(await checkoutDataReady(db, userId)).toBe(false);
    await db
      .updateTable('users')
      .set({ email: 'buyer@example.com' })
      .where('id', '=', userId)
      .execute();
    expect(await checkoutDataReady(db, userId)).toBe(true);

    // Новая версия оферты вступила в силу — согласие нужно заново.
    await db
      .insertInto('legal_documents')
      .values({
        type: 'offer',
        version: 'v2',
        title: 'Оферта',
        body: 'Новая редакция',
        // Часы БД: у черновика из миграции effective_from — её now().
        effective_from: sql<Date>`now()`,
      })
      .execute();
    expect(await missingConsents(db, userId)).toEqual(['offer']);
  });

  it('отказ от автосписаний: причина и канал из src/enums.ts, только добавление', async () => {
    const userId = await insertUser();
    const method = await db
      .insertInto('payment_methods')
      .values({ user_id: userId, provider_pm_id: 'pm-r', type: 'bank_card' })
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const reason of REVOCATION_REASONS) {
      for (const channel of REVOCATION_CHANNELS) {
        await db
          .insertInto('consent_revocations')
          .values({ user_id: userId, payment_method_id: method.id, reason, channel })
          .execute();
      }
    }
    await expect(
      db
        .insertInto('consent_revocations')
        .values({
          user_id: userId,
          payment_method_id: method.id,
          reason: 'expired' as never,
          channel: 'miniapp',
        })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db.deleteFrom('consent_revocations').where('user_id', '=', userId).execute(),
    ).rejects.toMatchObject(APPEND_ONLY);
  });
});

describe('webhook_events', () => {
  it('провайдер — из PAYMENT_PROVIDERS; событие и объект обязательны', async () => {
    await db
      .insertInto('webhook_events')
      .values({
        provider: 'yookassa',
        event: 'payment.succeeded',
        object_id: 'p-1',
        source_ip: '185.71.76.1',
        payload: JSON.stringify({ type: 'notification' }),
      })
      .execute();
    await expect(
      db
        .insertInto('webhook_events')
        .values({ provider: 'paypal' as never, event: 'x', object_id: 'y', payload: '{}' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db
        .insertInto('webhook_events')
        .values({ provider: 'stars', event: ' ', object_id: 'y', payload: '{}' })
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});
