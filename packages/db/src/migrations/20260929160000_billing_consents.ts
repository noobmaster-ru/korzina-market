import { type Kysely, sql } from 'kysely';

// Юридические документы, согласия и отказы, журнал вебхуков (PLAN §8.3 п. 1, п. 6; §9; §15;
// этап 5.2). Миграция «заморожена во времени»: Kysely<unknown>, значения CHECK продублированы
// из src/enums.ts.
//
// - `legal_documents` — версии оферты, условий автоплатежа, политики и согласия на обработку
//   ПД. Текст хранится здесь же, `sha256` считает БД: согласие ссылается на версию, и её текст
//   нельзя подменить задним числом (строки только добавляются). Действует последняя версия с
//   `effective_from <= now()`. Лендинг (этап 5.7) показывает действующую.
// - `consents` — каждое явное согласие (§8.3 п. 1): акцепт оферты и согласие на автоплатёж —
//   одно действие, две строки; согласие на обработку ПД — отдельное (ст. 9 152-ФЗ). Только
//   добавление: срок хранения — договор + 3 года (§9).
// - `consent_revocations` — отказ от автосписаний (376-ФЗ, «Отменить подписку», этап 5.6).
// - `webhook_events` — уведомления провайдера как есть: запись и задача, ответ 200 сразу.
//
// Черновики документов вставляются здесь же, как тариф в 20260927100100: без действующих
// версий не записать согласие, а значит — не оплатить. Тексты даст заказчик [уточнить];
// заменяются новой версией (строкой), а не правкой.

export async function up(db: Kysely<unknown>): Promise<void> {
  // Общая функция «только добавление» для журналов этапа 5.
  await sql`
    CREATE FUNCTION append_only() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '%: только добавление записей', TG_TABLE_NAME
        USING ERRCODE = 'insufficient_privilege';
    END
    $$
  `.execute(db);

  // ─── legal_documents (§9) ──────────────────────────────────────────────────
  await db.schema
    .createTable('legal_documents')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('type', 'text', (col) => col.notNull())
    .addColumn('version', 'text', (col) => col.notNull())
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('body', 'text', (col) => col.notNull())
    // Считает триггер ниже (generated-колонке нельзя: convert_to не immutable).
    .addColumn('sha256', 'text', (col) => col.notNull())
    .addColumn('effective_from', 'timestamptz', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('legal_documents_type_version_key', ['type', 'version'])
    .addCheckConstraint(
      'legal_documents_type_check',
      sql`type IN ('offer', 'autopay_terms', 'privacy', 'pd_consent')`,
    )
    .addCheckConstraint(
      'legal_documents_text_check',
      sql`btrim(version) <> '' AND btrim(title) <> '' AND body ~ '[^[:space:]]'`,
    )
    .execute();
  await sql`
    CREATE INDEX legal_documents_current_idx ON legal_documents (type, effective_from DESC)
  `.execute(db);
  // sha256 текста в UTF-8 — всегда из `body`: переданное значение перезаписывается.
  await sql`
    CREATE FUNCTION legal_documents_hash() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      NEW.sha256 := encode(sha256(convert_to(NEW.body, 'UTF8')), 'hex');
      RETURN NEW;
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER legal_documents_hash
    BEFORE INSERT ON legal_documents
    FOR EACH ROW EXECUTE FUNCTION legal_documents_hash()
  `.execute(db);

  // ─── consents / consent_revocations (§8.3 п. 1, §9) ─────────────────────────
  await db.schema
    .createTable('consents')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('restrict'),
    )
    // offer — акцепт оферты, autopay — согласие на автоплатёж, pd_processing — обработка ПД.
    .addColumn('type', 'text', (col) => col.notNull())
    .addColumn('document_id', 'uuid', (col) =>
      col.notNull().references('legal_documents.id').onDelete('restrict'),
    )
    // sha256 текста согласия, который видел пользователь (подпись у галочки).
    .addColumn('text_sha256', 'text', (col) => col.notNull())
    .addColumn('channel', 'text', (col) => col.notNull())
    // sha256 launch-данных платформы (initData), с которыми открыта сессия.
    .addColumn('launch_data_hash', 'text')
    .addColumn('ip', sql`inet`)
    .addColumn('ua', 'text')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('consents_type_check', sql`type IN ('offer', 'autopay', 'pd_processing')`)
    .addCheckConstraint('consents_channel_check', sql`channel IN ('miniapp', 'bot')`)
    .addCheckConstraint(
      'consents_hash_check',
      sql`text_sha256 ~ '^[0-9a-f]{64}$'
        AND (launch_data_hash IS NULL OR launch_data_hash ~ '^[0-9a-f]{64}$')`,
    )
    .execute();
  await sql`CREATE INDEX consents_user_idx ON consents (user_id, type, created_at DESC)`.execute(
    db,
  );

  await db.schema
    .createTable('consent_revocations')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('restrict'),
    )
    .addColumn('payment_method_id', 'uuid', (col) =>
      col.notNull().references('payment_methods.id').onDelete('restrict'),
    )
    // user_request — «Отменить подписку» (376-ФЗ), admin — из админки по обращению.
    .addColumn('reason', 'text', (col) => col.notNull())
    .addColumn('channel', 'text', (col) => col.notNull())
    .addColumn('ip', sql`inet`)
    .addColumn('ua', 'text')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint(
      'consent_revocations_reason_check',
      sql`reason IN ('user_request', 'admin')`,
    )
    .addCheckConstraint(
      'consent_revocations_channel_check',
      sql`channel IN ('miniapp', 'bot', 'admin')`,
    )
    .execute();
  await sql`
    CREATE INDEX consent_revocations_method_idx ON consent_revocations (payment_method_id)
  `.execute(db);

  for (const table of ['legal_documents', 'consents', 'consent_revocations']) {
    await sql`
      CREATE TRIGGER ${sql.raw(`${table}_append_only`)}
      BEFORE UPDATE OR DELETE ON ${sql.table(table)}
      FOR EACH ROW EXECUTE FUNCTION append_only()
    `.execute(db);
  }

  // Способ оплаты сохранён с согласием на автоплатёж (5.1 оставил колонку без FK).
  await sql`
    ALTER TABLE payment_methods ADD CONSTRAINT payment_methods_consent_id_fkey
    FOREIGN KEY (consent_id) REFERENCES consents (id) ON DELETE RESTRICT
  `.execute(db);

  // ─── webhook_events (§8.3 п. 6, §9) ────────────────────────────────────────
  await db.schema
    .createTable('webhook_events')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('provider', 'text', (col) => col.notNull())
    // payment.succeeded, payment.canceled, refund.succeeded… (у Stars — вид апдейта).
    .addColumn('event', 'text', (col) => col.notNull())
    .addColumn('object_id', 'text', (col) => col.notNull())
    .addColumn('source_ip', sql`inet`)
    .addColumn('payload', 'jsonb', (col) => col.notNull())
    .addColumn('received_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('processed_at', 'timestamptz')
    .addCheckConstraint('webhook_events_provider_check', sql`provider IN ('yookassa', 'stars')`)
    .addCheckConstraint(
      'webhook_events_text_check',
      sql`btrim(event) <> '' AND btrim(object_id) <> ''`,
    )
    .execute();
  await sql`
    CREATE INDEX webhook_events_object_idx ON webhook_events (provider, object_id, received_at)
  `.execute(db);
  await sql`
    CREATE INDEX webhook_events_unprocessed_idx ON webhook_events (received_at)
    WHERE processed_at IS NULL
  `.execute(db);

  // ─── Черновики документов до текстов заказчика [уточнить] ───────────────────
  await sql`
    INSERT INTO legal_documents (type, version, title, body, effective_from) VALUES
      ('offer', 'draft-2026-09-29', 'Публичная оферта',
       'Черновик. Текст публичной оферты предоставит заказчик.', now()),
      ('autopay_terms', 'draft-2026-09-29', 'Условия автоплатежей',
       'Черновик. Условия подключения и отключения автоплатежей предоставит заказчик.', now()),
      ('privacy', 'draft-2026-09-29', 'Политика обработки персональных данных',
       'Черновик. Текст политики обработки персональных данных предоставит заказчик.', now()),
      ('pd_consent', 'draft-2026-09-29', 'Согласие на обработку персональных данных',
       'Черновик. Текст согласия на обработку персональных данных предоставит заказчик.', now())
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE payment_methods DROP CONSTRAINT payment_methods_consent_id_fkey`.execute(
    db,
  );
  for (const table of ['webhook_events', 'consent_revocations', 'consents', 'legal_documents']) {
    await db.schema.dropTable(table).execute();
  }
  await sql`DROP FUNCTION legal_documents_hash()`.execute(db);
  await sql`DROP FUNCTION append_only()`.execute(db);
}
