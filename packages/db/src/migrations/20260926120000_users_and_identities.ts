import { type Kysely, sql } from 'kysely';

// Базовая схема пользователей (PLAN §9, §4.1). Миграции «заморожены во времени»: не зависят
// от сгенерированных типов DB (Kysely<unknown>) и не импортируют код пакета — значения CHECK
// продублированы из src/enums.ts намеренно.

export async function up(db: Kysely<unknown>): Promise<void> {
  // Общая триггерная функция для updated_at; понадобится и таблицам следующих этапов.
  await sql`
    CREATE FUNCTION set_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at := now();
      RETURN NEW;
    END
    $$
  `.execute(db);

  // Только платформонезависимые поля (§4.1). updated_at здесь нет: last_seen_at обновляется
  // при каждом входе, и updated_at просто повторял бы его; смену доступа фиксирует
  // access_state_changed_at.
  await db.schema
    .createTable('users')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    .addColumn('currency', 'text', (col) => col.notNull().defaultTo('RUB'))
    // Email для чека ЮKassa (§8.3), появляется в шторке оплаты.
    .addColumn('email', 'text')
    // Триал стартует атомарно на первом /start: оба поля ставятся одним UPDATE (§8.1).
    .addColumn('trial_started_at', 'timestamptz')
    .addColumn('trial_ends_at', 'timestamptz')
    .addColumn('access_state', 'text', (col) => col.notNull().defaultTo('inactive'))
    .addColumn('access_state_changed_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    // B3 отправляется один раз на пользователя (§7.2).
    .addColumn('faq_sent_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    // Строка появляется при первом контакте (bootstrap или /start), поэтому сразу now().
    .addColumn('last_seen_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('users_currency_check', sql`currency IN ('RUB', 'KZT')`)
    // [уточнить] Набор состояний в плане не перечислен — взяты статусы /v1/billing (§6.2).
    .addCheckConstraint(
      'users_access_state_check',
      sql`access_state IN ('inactive', 'trial', 'paid', 'past_due')`,
    )
    .addCheckConstraint(
      'users_trial_check',
      sql`(trial_started_at IS NULL) = (trial_ends_at IS NULL)
        AND (trial_ends_at IS NULL OR trial_ends_at > trial_started_at)`,
    )
    .execute();

  // Внешние аккаунты и всё платформенное состояние (§4.1). Telegram id — только здесь (§9).
  await db.schema
    .createTable('user_identities')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`uuidv7()`))
    // CASCADE: identity — часть пользователя и сама по себе смысла не имеет; при удалении
    // пользователя по запросу (§9, сроки хранения) его платформенные ПД уходят вместе с ним.
    // Удаление пользователя с платежами запретят FK платёжных таблиц (этап 5, RESTRICT).
    .addColumn('user_id', 'uuid', (col) => col.notNull().references('users.id').onDelete('cascade'))
    .addColumn('platform', 'text', (col) => col.notNull())
    .addColumn('external_id', 'bigint', (col) => col.notNull())
    .addColumn('username', 'text')
    // У Telegram first_name обязателен, но для MAX формат неизвестен — оставляем NULL.
    .addColumn('first_name', 'text')
    .addColumn('last_name', 'text')
    .addColumn('language_code', 'text')
    .addColumn('avatar_key', 'text')
    .addColumn('bot_started_at', 'timestamptz')
    // В initData поле передаётся только со значением true, отсутствие означает false.
    .addColumn('allows_write_to_pm', 'boolean', (col) => col.notNull().defaultTo(false))
    .addColumn('bot_blocked_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('user_identities_platform_check', sql`platform IN ('telegram', 'max')`)
    .addUniqueConstraint('user_identities_platform_external_id_key', ['platform', 'external_id'])
    // Один аккаунт платформы на пользователя: сейчас пользователь = один Telegram-аккаунт (§8.1).
    // Этот же индекс ведёт по user_id, отдельный индекс не нужен.
    .addUniqueConstraint('user_identities_user_id_platform_key', ['user_id', 'platform'])
    .execute();

  // WHEN: upsert при каждом входе без изменений профиля не сдвигает updated_at.
  await sql`
    CREATE TRIGGER user_identities_set_updated_at
    BEFORE UPDATE ON user_identities
    FOR EACH ROW
    WHEN (OLD.* IS DISTINCT FROM NEW.*)
    EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('user_identities').execute();
  await db.schema.dropTable('users').execute();
  await sql`DROP FUNCTION set_updated_at()`.execute(db);
}
