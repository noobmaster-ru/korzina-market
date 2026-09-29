import { type Kysely, sql } from 'kysely';

// Подписки и платежи (PLAN §8.1, §8.3, §8.4, §9; этап 5.1): `payment_methods`, `subscriptions`,
// `payments`, `refunds`. Согласия, юридические документы и журнал вебхуков — этап 5.2.
//
// Инварианты, на которые опирается код (apps/worker `applyPayment`, @tema/domain):
// - подписки и платежи пользователя меняются только под блокировкой его строки `users`
//   (`SELECT … FOR UPDATE`): доступ, канал и оплата не расходятся (§4 принцип 4, §7.4);
// - одна подписка с автопродлением на пользователя — частичный UNIQUE (§8.1, «Конфликт
//   провайдеров»); сработал после приёма денег — это не ошибка, а +период без автопродления;
// - платёж находится по `metadata.payment_row_id` = `payments.id` (§8.3 п. 5), повтор
//   обработки ничего не меняет (`processed_at`).
// Внешние ключи на `users` — RESTRICT: платежи храним не меньше 5 лет (§9, «Сроки хранения»),
// пользователя с платежами удалить нельзя.
//
// Миграция «заморожена во времени»: Kysely<unknown>, значения CHECK продублированы из
// src/enums.ts (test/schema.test.ts сверяет).

export async function up(db: Kysely<unknown>): Promise<void> {
  // ─── payment_methods: сохранённые способы оплаты ЮKassa (§8.3, «Автопродление») ──
  // Stars своих способов оплаты у нас не имеет: подписку ведёт Telegram. Маску карты отдаём в
  // `/v1/billing`, на экранах её нет (§6.2). Удалить способ в ЮKassa нельзя — отказ от
  // автосписаний (376-ФЗ) живёт здесь: `revoked_by_user` навсегда, повторное включение — только
  // новой оплатой с сохранением нового способа.
  await db.schema
    .createTable('payment_methods')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('restrict'),
    )
    // `payment_method.id` ЮKassa.
    .addColumn('provider_pm_id', 'text', (col) => col.notNull().unique())
    // `payment_method.type`: bank_card, yoo_money, sbp, sberbank…
    .addColumn('type', 'text', (col) => col.notNull())
    .addColumn('card_first6', 'text')
    .addColumn('card_last4', 'text')
    .addColumn('card_type', 'text')
    .addColumn('expiry_month', 'smallint')
    .addColumn('expiry_year', 'smallint')
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('active'))
    // Согласие на автоплатёж, с которым способ сохранён (`consents`, этап 5.2; FK — там же).
    .addColumn('consent_id', 'uuid')
    .addColumn('revoked_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('payment_methods_type_check', sql`btrim(type) <> ''`)
    .addCheckConstraint(
      'payment_methods_card_check',
      sql`(card_first6 IS NULL OR card_first6 ~ '^[0-9]{6}$')
        AND (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$')
        AND (expiry_month IS NULL OR expiry_month BETWEEN 1 AND 12)
        AND (expiry_year IS NULL OR expiry_year BETWEEN 2000 AND 2100)`,
    )
    .addCheckConstraint(
      'payment_methods_status_check',
      sql`status IN ('active', 'revoked_by_user', 'invalid')`,
    )
    .addCheckConstraint(
      'payment_methods_revoked_check',
      sql`(status = 'revoked_by_user') = (revoked_at IS NOT NULL)`,
    )
    .execute();
  await sql`CREATE INDEX payment_methods_user_idx ON payment_methods (user_id)`.execute(db);

  // ─── subscriptions (§8.1, §9) ───────────────────────────────────────────────
  // Цена и длина периода фиксируются при оформлении (`price_*`, `period_days`): новая цена
  // тарифа — для новых подписок, у Stars иначе и нельзя [уточнить]. `period_no` — номер
  // последнего оплаченного периода (`metadata.period_no`, ключ автосписания §8.3).
  // `next_charge_at` — только у ЮKassa с автопродлением: Stars списывает Telegram сам.
  // `grace_until` — только у `past_due`: доступ до последней попытки списания (§19 п. 6).
  await db.schema
    .createTable('subscriptions')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('restrict'),
    )
    .addColumn('plan_id', 'uuid', (col) =>
      col.notNull().references('plans.id').onDelete('restrict'),
    )
    .addColumn('provider', 'text', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('active'))
    .addColumn('auto_renew', 'boolean', (col) => col.notNull())
    .addColumn('current_period_start', 'timestamptz', (col) => col.notNull())
    .addColumn('current_period_end', 'timestamptz', (col) => col.notNull())
    .addColumn('next_charge_at', 'timestamptz')
    .addColumn('payment_method_id', 'uuid', (col) =>
      col.references('payment_methods.id').onDelete('restrict'),
    )
    // Stars: `telegram_payment_charge_id` первой оплаты — для editUserStarSubscription (§8.4).
    .addColumn('provider_ref', 'text')
    // Stars: payload счёта; по нему находятся продления и апдейт `subscription` (§8.4).
    .addColumn('invoice_payload', 'text', (col) => col.unique())
    .addColumn('price_amount', 'bigint', (col) => col.notNull())
    .addColumn('price_currency', 'text', (col) => col.notNull())
    .addColumn('period_days', 'integer', (col) => col.notNull())
    .addColumn('period_no', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('dunning_attempt', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('grace_until', 'timestamptz')
    .addColumn('expired_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('subscriptions_provider_check', sql`provider IN ('yookassa', 'stars')`)
    .addCheckConstraint(
      'subscriptions_status_check',
      sql`status IN ('active', 'past_due', 'expired')`,
    )
    .addCheckConstraint(
      'subscriptions_period_check',
      sql`current_period_end > current_period_start AND period_days > 0 AND period_no >= 1`,
    )
    .addCheckConstraint(
      'subscriptions_price_check',
      sql`price_amount > 0 AND price_currency IN ('RUB', 'XTR')
        AND (provider = 'yookassa') = (price_currency = 'RUB')`,
    )
    .addCheckConstraint(
      'subscriptions_provider_fields_check',
      sql`(provider = 'yookassa' OR (payment_method_id IS NULL AND next_charge_at IS NULL))
        AND (provider = 'stars' OR invoice_payload IS NULL)`,
    )
    // Без автопродления списаний нет; автопродление ЮKassa — только с сохранённым способом.
    .addCheckConstraint(
      'subscriptions_auto_renew_check',
      sql`(auto_renew OR next_charge_at IS NULL)
        AND NOT (provider = 'yookassa' AND auto_renew AND payment_method_id IS NULL)`,
    )
    .addCheckConstraint(
      'subscriptions_expired_check',
      sql`(status = 'expired') = (expired_at IS NOT NULL)
        AND (status <> 'expired' OR (NOT auto_renew AND grace_until IS NULL))`,
    )
    .addCheckConstraint(
      'subscriptions_dunning_check',
      sql`dunning_attempt >= 0 AND (grace_until IS NULL OR status = 'past_due')`,
    )
    .execute();
  // Одна подписка с автопродлением на пользователя (§8.1, §9).
  await sql`
    CREATE UNIQUE INDEX subscriptions_one_auto_renew_idx ON subscriptions (user_id)
    WHERE auto_renew AND status IN ('active', 'past_due')
  `.execute(db);
  // Автосписания `billing.charge_due` (§9, §10).
  await sql`CREATE INDEX subscriptions_status_next_charge_idx ON subscriptions (status, next_charge_at)`.execute(
    db,
  );
  // Подписки пользователя: доступ (`active`/`past_due`) и история в админке.
  await sql`CREATE INDEX subscriptions_user_idx ON subscriptions (user_id, created_at)`.execute(db);

  // ─── payments (§8.3, §8.4, §9) ─────────────────────────────────────────────
  // Строка ЮKassa коммитится до запроса к провайдеру (`creating`, `idempotence_key`, §8.3 п. 2).
  // `superseded_by` — «🔁 Обновить ссылку»: второй успешный платёж цепочки — дубль (§8.3 п. 8).
  // `period_*` — какой период оплачен: возврат откатывает подписку к его началу (§8.3 п. 9).
  // `processed_at` — окончательный исход обработан (`applyPayment`), повтор ничего не меняет.
  await db.schema
    .createTable('payments')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('restrict'),
    )
    .addColumn('subscription_id', 'uuid', (col) =>
      col.references('subscriptions.id').onDelete('restrict'),
    )
    .addColumn('provider', 'text', (col) => col.notNull())
    // ЮKassa — `payment.id`; Stars — `telegram_payment_charge_id`.
    .addColumn('provider_payment_id', 'text')
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('amount', 'bigint', (col) => col.notNull())
    .addColumn('currency', 'text', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('creating'))
    .addColumn('idempotence_key', 'text', (col) => col.unique())
    .addColumn('confirmation_url', 'text')
    // Одноразовый токен редиректора `/pay/checkout?t=` Mini App (§8.3 п. 3, этап 5.2).
    .addColumn('link_token', 'text', (col) => col.unique())
    .addColumn('superseded_by', 'uuid', (col) => col.references('payments.id').onDelete('restrict'))
    .addColumn('stars_payload', 'text')
    .addColumn('period_no', 'integer')
    .addColumn('period_start', 'timestamptz')
    .addColumn('period_end', 'timestamptz')
    .addColumn('payment_method_id', 'uuid', (col) =>
      col.references('payment_methods.id').onDelete('restrict'),
    )
    .addColumn('cancellation_party', 'text')
    .addColumn('cancellation_reason', 'text')
    .addColumn('paid_at', 'timestamptz')
    .addColumn('processed_at', 'timestamptz')
    // Последний ответ провайдера как есть — для разбора спорных случаев.
    .addColumn('raw', 'jsonb')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('payments_provider_payment_id_key', ['provider', 'provider_payment_id'])
    .addCheckConstraint('payments_provider_check', sql`provider IN ('yookassa', 'stars')`)
    .addCheckConstraint('payments_kind_check', sql`kind IN ('initial', 'renewal', 'manual')`)
    .addCheckConstraint(
      'payments_status_check',
      sql`status IN ('creating', 'pending', 'pre_checkout', 'succeeded', 'canceled', 'duplicate',
        'refunded')`,
    )
    .addCheckConstraint(
      'payments_amount_check',
      sql`amount > 0 AND currency IN ('RUB', 'XTR') AND (provider = 'yookassa') = (currency = 'RUB')`,
    )
    // ЮKassa — всегда с ключом идемпотентности; ссылки и редиректор — только у неё; payload и
    // резерв счёта — только у Stars.
    .addCheckConstraint(
      'payments_provider_fields_check',
      sql`(provider = 'stars' OR idempotence_key IS NOT NULL)
        AND (provider = 'yookassa' OR (confirmation_url IS NULL AND link_token IS NULL))
        AND (provider = 'stars' OR (stars_payload IS NULL AND status <> 'pre_checkout'))`,
    )
    .addCheckConstraint(
      'payments_confirmation_url_check',
      sql`confirmation_url IS NULL OR confirmation_url ~ '^https://'`,
    )
    // Деньги пришли — есть время оплаты: succeeded, дубль и возвращённый.
    .addCheckConstraint(
      'payments_paid_check',
      sql`(status IN ('succeeded', 'duplicate', 'refunded')) = (paid_at IS NOT NULL)`,
    )
    .addCheckConstraint(
      'payments_period_check',
      sql`(period_start IS NULL) = (period_end IS NULL)
        AND (period_end IS NULL OR period_end > period_start)
        AND (period_no IS NULL OR period_no >= 1)`,
    )
    .addCheckConstraint(
      'payments_superseded_check',
      sql`superseded_by IS NULL OR superseded_by <> id`,
    )
    .execute();
  // Сверка ЮKassa: `creating`/`pending` младше 70 минут (§8.3 п. 7, §10).
  await sql`
    CREATE INDEX payments_open_idx ON payments (created_at)
    WHERE status IN ('creating', 'pending')
  `.execute(db);
  await sql`CREATE INDEX payments_user_idx ON payments (user_id, created_at)`.execute(db);
  await sql`CREATE INDEX payments_subscription_idx ON payments (subscription_id)`.execute(db);
  await sql`CREATE INDEX payments_superseded_by_idx ON payments (superseded_by)`.execute(db);
  await sql`
    CREATE INDEX payments_stars_payload_idx ON payments (stars_payload)
    WHERE stars_payload IS NOT NULL
  `.execute(db);

  // ─── refunds (§8.3 п. 8–9, §9) ─────────────────────────────────────────────
  // Частичный возврат возможен, поэтому возвратов у платежа может быть несколько.
  // `idempotence_key` — ЮKassa (`refund-<payment_id>` у дубля); Stars возвращает синхронно.
  await db.schema
    .createTable('refunds')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('payment_id', 'uuid', (col) =>
      col.notNull().references('payments.id').onDelete('restrict'),
    )
    .addColumn('provider_refund_id', 'text', (col) => col.unique())
    .addColumn('amount', 'bigint', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('pending'))
    .addColumn('reason', 'text', (col) => col.notNull())
    .addColumn('idempotence_key', 'text', (col) => col.unique())
    // Кто вернул из админки (§11: ручные действия пишутся в аудит).
    .addColumn('admin_id', 'uuid', (col) => col.references('admin_users.id'))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('refunds_amount_check', sql`amount > 0`)
    .addCheckConstraint('refunds_status_check', sql`status IN ('pending', 'succeeded', 'canceled')`)
    .addCheckConstraint(
      'refunds_reason_check',
      sql`reason IN ('duplicate', 'admin', 'external') AND (reason = 'admin') = (admin_id IS NOT NULL)`,
    )
    .execute();
  await sql`CREATE INDEX refunds_payment_idx ON refunds (payment_id)`.execute(db);

  for (const table of ['payment_methods', 'subscriptions', 'payments', 'refunds']) {
    await sql`
      CREATE TRIGGER ${sql.raw(`${table}_set_updated_at`)}
      BEFORE UPDATE ON ${sql.table(table)}
      FOR EACH ROW
      WHEN (OLD.* IS DISTINCT FROM NEW.*)
      EXECUTE FUNCTION set_updated_at()
    `.execute(db);
  }

  // ─── B6 «оплата произведена успешно» (§7.2, 9290) ──────────────────────────
  // Учёт: одно B6 на платёж (`ref` — `payments.id`). Баннер 1:1 — как у B1 и B4; пока его нет,
  // сообщение уходит текстом (решение заказчика 29.09.2026).
  await sql`ALTER TABLE notifications_sent DROP CONSTRAINT notifications_sent_kind_check`.execute(
    db,
  );
  await sql`
    ALTER TABLE notifications_sent ADD CONSTRAINT notifications_sent_kind_check
    CHECK (kind IN ('b1', 'b3', 'b4', 'b6', 'invite'))
  `.execute(db);
  await sql`INSERT INTO bot_assets (key) VALUES ('b6')`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM bot_assets WHERE key = 'b6'`.execute(db);
  await sql`DELETE FROM notifications_sent WHERE kind = 'b6'`.execute(db);
  await sql`ALTER TABLE notifications_sent DROP CONSTRAINT notifications_sent_kind_check`.execute(
    db,
  );
  await sql`
    ALTER TABLE notifications_sent ADD CONSTRAINT notifications_sent_kind_check
    CHECK (kind IN ('b1', 'b3', 'b4', 'invite'))
  `.execute(db);
  for (const table of ['refunds', 'payments', 'subscriptions', 'payment_methods']) {
    await db.schema.dropTable(table).execute();
  }
}
