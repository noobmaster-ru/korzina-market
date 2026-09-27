import { type Kysely, sql } from 'kysely';

// Настройки, тариф, курс, админка и версия кэша каталога этапа 1.1 (PLAN §6.4, §8.1, §8.2,
// §8.5, §9, §11). Миграция «заморожена во времени»: Kysely<unknown>, значения CHECK
// продублированы из src/enums.ts.
// Строки по умолчанию (тариф и настройки) вставляются здесь же: без них API не соберёт
// bootstrap и ответ 402 (§6.2, правило paywall 5), а админка правит их, а не создаёт.

export async function up(db: Kysely<unknown>): Promise<void> {
  // ─── plans: тариф (§8.1), правится в админке (§11) ─────────────────────────
  await db.schema
    .createTable('plans')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // «Подписка {BRAND}» — надзаголовок SubscriptionCard [9305]; бренд подставляется при выводе.
    .addColumn('title', 'text', (col) => col.notNull())
    // «/мес» [9305].
    .addColumn('period_label', 'text', (col) => col.notNull())
    // Копейки (§9): 49900 = 499 ₽ [решение 6].
    .addColumn('price_rub', 'bigint', (col) => col.notNull())
    // Звёзды Telegram: 299 ⭐ (§8.1).
    .addColumn('price_xtr', 'integer', (col) => col.notNull())
    .addColumn('trial_days', 'integer', (col) => col.notNull())
    // 30 дней у обоих провайдеров (§8.1, §19 п. 5).
    .addColumn('period_days', 'integer', (col) => col.notNull())
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('plans_title_check', sql`btrim(title) <> ''`)
    .addCheckConstraint('plans_price_rub_check', sql`price_rub > 0`)
    .addCheckConstraint('plans_price_xtr_check', sql`price_xtr > 0`)
    .addCheckConstraint('plans_trial_days_check', sql`trial_days >= 0`)
    .addCheckConstraint('plans_period_days_check', sql`period_days > 0`)
    .execute();
  // Один действующий тариф: его цены уходят в bootstrap, 402 и шторку оплаты. Смена тарифа —
  // правка строки или новая строка с выключением старой (подписки этапа 5 ссылаются на plan_id).
  await sql`CREATE UNIQUE INDEX plans_single_active_idx ON plans ((true)) WHERE is_active`.execute(
    db,
  );
  await sql`
    INSERT INTO plans (title, period_label, price_rub, price_xtr, trial_days, period_days)
    VALUES ('Подписка {BRAND}', '/мес', 49900, 299, 30, 30)
  `.execute(db);

  // ─── app_settings: одна типизированная строка (§9, §11) ─────────────────────
  // Не ключ-значение: у каждой настройки свой тип, CHECK и значение по умолчанию, а новая
  // настройка — обычная expand-миграция.
  await db.schema
    .createTable('app_settings')
    // Всегда true: в таблице ровно одна строка.
    .addColumn('id', 'boolean', (col) => col.primaryKey().defaultTo(true))
    // Флаги оплаты (§8.2): работают без релиза — страховка на случай предупреждения Telegram.
    // По умолчанию выключены, включает админ в админке: ЮKassa — когда готов этап 5, Stars —
    // ещё и после юридической оценки (§20, §19 п. 28 [уточнить у юриста]).
    .addColumn('yookassa_enabled_in_bot', 'boolean', (col) => col.notNull().defaultTo(false))
    .addColumn('yookassa_enabled_in_miniapp', 'boolean', (col) => col.notNull().defaultTo(false))
    .addColumn('stars_enabled', 'boolean', (col) => col.notNull().defaultTo(false))
    // Наценка на курс ЦБ в процентах: 13 = +13% (у конкурента), по умолчанию 0 (§8.5, §19 п. 14).
    .addColumn('kzt_markup_percent', sql`numeric(6, 2)`, (col) => col.notNull().defaultTo(0))
    // Дубль оплаты: возврат (по умолчанию) или +период (§8.3 п. 8, §19 п. 9).
    .addColumn('duplicate_policy', 'text', (col) => col.notNull().defaultTo('refund'))
    // Общий rate limit по users.id и отдельный на поиск, запросов в минуту (§6.4).
    .addColumn('rate_limit_per_min', 'integer', (col) => col.notNull().defaultTo(120))
    .addColumn('search_rate_limit_per_min', 'integer', (col) => col.notNull().defaultTo(30))
    // Задержка FAQ бота (B3) после старта триала, секунды (§7.2, §10: 660 с).
    .addColumn('faq_delay_s', 'integer', (col) => col.notNull().defaultTo(660))
    // Версия кэша каталога (§6.4): увеличивает триггер bump_catalog_version (ниже).
    .addColumn('catalog_version', 'bigint', (col) => col.notNull().defaultTo(1))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('app_settings_single_row_check', sql`id`)
    .addCheckConstraint(
      'app_settings_kzt_markup_check',
      sql`kzt_markup_percent >= 0 AND kzt_markup_percent <= 1000`,
    )
    .addCheckConstraint(
      'app_settings_duplicate_policy_check',
      sql`duplicate_policy IN ('refund', 'extend')`,
    )
    .addCheckConstraint(
      'app_settings_limits_check',
      sql`rate_limit_per_min > 0 AND search_rate_limit_per_min > 0 AND faq_delay_s >= 0`,
    )
    .addCheckConstraint('app_settings_catalog_version_check', sql`catalog_version > 0`)
    .execute();
  await sql`INSERT INTO app_settings DEFAULT VALUES`.execute(db);

  // ─── fx_rates: курс KZT (§8.5) ──────────────────────────────────────────────
  await db.schema
    .createTable('fx_rates')
    // Дата курса по источнику (у ЦБ — дата установления), не дата запроса.
    .addColumn('date', 'date', (col) => col.notNull())
    .addColumn('source', 'text', (col) => col.notNull())
    // rate — сколько quote за 1 base: для base=RUB, quote=KZT это ₸ за 1 ₽ (5,24 на 9296).
    // Без наценки: kzt_markup_percent применяется при выдаче (bootstrap).
    .addColumn('base', 'text', (col) => col.notNull())
    .addColumn('quote', 'text', (col) => col.notNull())
    .addColumn('rate', 'numeric', (col) => col.notNull())
    // Когда получен последний раз (fx.fetch раз в час перезаписывает курс той же даты).
    .addColumn('fetched_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addPrimaryKeyConstraint('fx_rates_pkey', ['base', 'quote', 'date', 'source'])
    .addCheckConstraint('fx_rates_source_check', sql`source IN ('cbr', 'nbk')`)
    .addCheckConstraint(
      'fx_rates_currency_check',
      sql`base ~ '^[A-Z]{3}$' AND quote ~ '^[A-Z]{3}$' AND base <> quote`,
    )
    .addCheckConstraint('fx_rates_rate_check', sql`rate > 0`)
    .execute();

  // ─── admin_users (§11): email + пароль (argon2) + TOTP ──────────────────────
  await db.schema
    .createTable('admin_users')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // Хранится в нижнем регистре: UNIQUE без citext.
    .addColumn('email', 'text', (col) => col.notNull().unique())
    // PHC-строка argon2id (@node-rs/argon2).
    .addColumn('password_hash', 'text', (col) => col.notNull())
    // Секрет TOTP. Обязателен: вход без второго фактора не предусмотрен (§11). Шифруется
    // AES-256-GCM ключом ADMIN_TOTP_KEY (apps/api/src/admin/totp.ts); без ключа (только dev) —
    // base32 как есть. На серверах ключ обязателен (infra/compose.prod.yaml).
    .addColumn('totp_secret', 'text', (col) => col.notNull())
    // Последний принятый шаг TOTP: один код не принимается дважды (RFC 6238 §5.2).
    .addColumn('totp_last_step', 'bigint')
    .addColumn('role', 'text', (col) => col.notNull())
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('last_login_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint(
      'admin_users_email_check',
      sql`email = lower(btrim(email)) AND email LIKE '_%@_%'`,
    )
    .addCheckConstraint('admin_users_password_hash_check', sql`password_hash LIKE '$argon2%'`)
    .addCheckConstraint('admin_users_role_check', sql`role IN ('admin', 'moderator')`)
    .execute();

  // ─── audit_log: журнал правок админки (§11), только добавление ───────────────
  await db.schema
    .createTable('audit_log')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // NULL — действие системы (воркер, импорт). Админов не удаляют, а выключают (is_active),
    // поэтому FK без каскада: журнал не теряет автора.
    .addColumn('actor_id', 'uuid', (col) => col.references('admin_users.id'))
    // Например: create, update, delete, reorder, login, login_failed.
    .addColumn('action', 'text', (col) => col.notNull())
    // Таблица или область: products, suppliers, app_settings, admin_auth…
    .addColumn('entity', 'text', (col) => col.notNull())
    .addColumn('entity_id', 'text')
    // Изменённые поля {поле: [было, стало]} или снимок — формат за admin API.
    .addColumn('diff', 'jsonb')
    .addColumn('ip', sql`inet`)
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('audit_log_action_check', sql`btrim(action) <> ''`)
    .addCheckConstraint('audit_log_entity_check', sql`btrim(entity) <> ''`)
    .execute();
  await sql`
    CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id, created_at DESC)
  `.execute(db);
  await sql`CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, created_at DESC)`.execute(db);

  await sql`
    CREATE FUNCTION audit_log_append_only() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'audit_log: только добавление записей'
        USING ERRCODE = 'insufficient_privilege';
    END
    $$
  `.execute(db);
  await sql`
    CREATE TRIGGER audit_log_append_only
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_append_only()
  `.execute(db);

  for (const table of ['plans', 'admin_users']) {
    await sql`
      CREATE TRIGGER ${sql.raw(`${table}_set_updated_at`)}
      BEFORE UPDATE ON ${sql.table(table)}
      FOR EACH ROW
      WHEN (OLD.* IS DISTINCT FROM NEW.*)
      EXECUTE FUNCTION set_updated_at()
    `.execute(db);
  }
  // updated_at настроек — время правки настроек в админке, а не каждого увеличения версии
  // каталога (его делает триггер ниже на любую правку каталога).
  await sql`
    CREATE TRIGGER app_settings_set_updated_at
    BEFORE UPDATE ON app_settings
    FOR EACH ROW
    WHEN (OLD.* IS DISTINCT FROM NEW.* AND OLD.catalog_version = NEW.catalog_version)
    EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  // ─── Версия кэша каталога (§6.4) ────────────────────────────────────────────
  // Любая запись в таблицы каталога — из админки, будущего импорта или воркера картинок —
  // увеличивает `app_settings.catalog_version` один раз на транзакцию. Так версию нельзя
  // «забыть» поднять, а новая версия видна ровно тогда же, когда и новые данные (в той же
  // транзакции): читатель, увидевший версию N+1, увидит и данные N+1.
  //
  // Отложенный (DEFERRABLE INITIALLY DEFERRED) триггер строк срабатывает при COMMIT, когда
  // блокировки строк каталога уже взяты: строка app_settings блокируется последней, и две
  // транзакции с правками каталога не могут взаимно заблокироваться через неё. Повторные
  // срабатывания в той же транзакции отсекает транзакционный флаг (set_config(..., true)).
  // Избранное и журнал контактов — данные пользователей, версию не меняют.
  await sql`
    CREATE FUNCTION bump_catalog_version() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE
      xact text := pg_current_xact_id()::text;
    BEGIN
      IF current_setting('tema.catalog_version_bumped_in', true) IS DISTINCT FROM xact THEN
        UPDATE app_settings SET catalog_version = catalog_version + 1;
        PERFORM set_config('tema.catalog_version_bumped_in', xact, true);
      END IF;
      RETURN NULL;
    END
    $$
  `.execute(db);
  for (const table of CATALOG_TABLES) {
    await sql`
      CREATE CONSTRAINT TRIGGER ${sql.raw(`${table}_bump_catalog_version`)}
      AFTER INSERT OR UPDATE OR DELETE ON ${sql.table(table)}
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION bump_catalog_version()
    `.execute(db);
  }
}

/** Таблицы, правка которых меняет публичные ответы каталога (§6.4). */
const CATALOG_TABLES = [
  'categories',
  'tiles',
  'suppliers',
  'supplier_categories',
  'supplier_contacts',
  'products',
  'product_images',
  'faq_items',
] as const;

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of CATALOG_TABLES) {
    await sql`
      DROP TRIGGER ${sql.raw(`${table}_bump_catalog_version`)} ON ${sql.table(table)}
    `.execute(db);
  }
  await sql`DROP FUNCTION bump_catalog_version()`.execute(db);
  for (const table of ['audit_log', 'admin_users', 'fx_rates', 'app_settings', 'plans']) {
    await db.schema.dropTable(table).execute();
  }
  await sql`DROP FUNCTION audit_log_append_only()`.execute(db);
}
