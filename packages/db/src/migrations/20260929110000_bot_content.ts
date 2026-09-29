import { type Kysely, sql } from 'kysely';

// Тексты и баннеры бота (PLAN §7.1, §9 `bot_texts` / `bot_assets`, §11, §12.8; этап 4.2).
// Миграция «заморожена во времени»: Kysely<unknown>.

export async function up(db: Kysely<unknown>): Promise<void> {
  // ─── bot_texts: правки админки поверх текстов по умолчанию ─────────────────
  // Реестр ключей, форматы, лимиты и тексты по умолчанию — в коде (@tema/telegram,
  // bot-texts.ts). Здесь только то, что админ поменял: нет строки — действует текст по
  // умолчанию, «Сбросить» удаляет строку. Проверки текста (HTML Telegram, плейсхолдеры, длина)
  // делает admin API до записи: они зависят от реестра, которого БД не знает.
  await db.schema
    .createTable('bot_texts')
    .addColumn('key', 'text', (col) => col.primaryKey())
    .addColumn('body', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('bot_texts_key_check', sql`key ~ '^[a-z0-9]+([._][a-z0-9]+)*$'`)
    // Хоть один непробельный символ: btrim без аргументов срезает только пробелы, не переводы строк.
    .addCheckConstraint('bot_texts_body_check', sql`body ~ '[^[:space:]]'`)
    .execute();

  // ─── bot_assets: баннеры сообщений (§12.8) ──────────────────────────────────
  // Строка на слот: B1 и B4 — 1:1, B3 — 16:9 (B6 добавит этап 5). Нет картинки — сообщение
  // уходит текстом (решение заказчика 29.09.2026). Загрузка — как у картинки плитки: admin API
  // ставит `upload_key` вместе с задачей images.process, worker пишет обработанный оригинал
  // (`s3_key`, размеры), только если ждали именно эту загрузку, и сбрасывает кэш `file_id`.
  // `telegram_file_id` — id фото в Telegram после первой отправки (§7.1): дальше баннер уходит
  // по нему, без повторной загрузки. Он действует для `telegram_file_key` — того `s3_key`,
  // который загружали: пока worker отправлял старый баннер, админ мог загрузить новый.
  await db.schema
    .createTable('bot_assets')
    .addColumn('key', 'text', (col) => col.primaryKey())
    .addColumn('s3_key', 'text')
    .addColumn('width', 'integer')
    .addColumn('height', 'integer')
    .addColumn('upload_key', 'text')
    .addColumn('telegram_file_id', 'text')
    .addColumn('telegram_file_key', 'text')
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addCheckConstraint('bot_assets_key_check', sql`key ~ '^[a-z0-9]+$'`)
    .addCheckConstraint(
      'bot_assets_image_check',
      sql`(s3_key IS NULL) = (width IS NULL) AND (s3_key IS NULL) = (height IS NULL)
        AND (width IS NULL OR (width > 0 AND height > 0))
        AND (s3_key IS NULL OR starts_with(s3_key, 'images/'))`,
    )
    .addCheckConstraint(
      'bot_assets_file_id_check',
      sql`(telegram_file_id IS NULL) = (telegram_file_key IS NULL)`,
    )
    .execute();
  await sql`
    CREATE TRIGGER bot_assets_set_updated_at
    BEFORE UPDATE ON bot_assets
    FOR EACH ROW
    WHEN (OLD.* IS DISTINCT FROM NEW.*)
    EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`INSERT INTO bot_assets (key) VALUES ('b1'), ('b3'), ('b4')`.execute(db);

  // ─── Контакт поддержки `{SUPPORT}` ─────────────────────────────────────────
  // Username без «@» (правила Telegram: 5–32 символа, латиница, цифры, «_», с буквы).
  // Временно — username пользователя, ведущего проект (решение 29.09.2026); до пилота его
  // заменят на менеджера заказчика в «Настройках» админки. NULL — ответы бота без контакта.
  await db.schema.alterTable('app_settings').addColumn('support_username', 'text').execute();
  await db.schema
    .alterTable('app_settings')
    .addCheckConstraint(
      'app_settings_support_username_check',
      sql`support_username ~ '^[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$'`,
    )
    .execute();
  await sql`UPDATE app_settings SET support_username = 'noobmaster_rus'`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('app_settings').dropColumn('support_username').execute();
  await db.schema.dropTable('bot_assets').execute();
  await db.schema.dropTable('bot_texts').execute();
}
