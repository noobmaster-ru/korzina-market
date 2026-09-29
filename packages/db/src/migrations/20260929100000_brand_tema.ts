import { type Kysely, type RawBuilder, sql } from 'kysely';

// Бренд «ТЕМА» вместо плейсхолдеров `{BRAND…}` и FAQ без конкурсов (решения заказчика
// 29.09.2026: название бренда; конфликт #4 TEXTS.md). Сиды уже пишут новые тексты
// (src/seeds/catalog.ts), а базы, наполненные до этого, правит эта миграция:
// - плейсхолдеры в тарифе и FAQ приложения — там, где они ещё остались: правка админа, которая
//   их убрала, не трогается;
// - фраза о конкурсах и призах — только точный текст сида, переписанный админом абзац остаётся.
// Правка `faq_items` поднимает версию кэша каталога (триггер bump_catalog_version).
//
// Миграция «заморожена во времени»: Kysely<unknown>, тексты — литералами.

const BRAND = [
  ['{BRAND_PREP}', 'ТЕМЕ'],
  ['{BRAND_ACC}', 'ТЕМУ'],
  ['{BRAND}', 'ТЕМА'],
] as const;

const CONTESTS_BEFORE =
  'Продлевая подписку, Вы сохраняете доступ к ежедневным обновлениям, интересным конкурсам и возможность выиграть ценные призы.';
const CONTESTS_AFTER = 'Продлевая подписку, Вы сохраняете доступ к ежедневным обновлениям.';

/** `replace(…)` по всем формам бренда: SQL-выражение над текстом `value`. */
function withBrand(value: RawBuilder<unknown>): RawBuilder<unknown> {
  let expr = value;
  for (const [placeholder, brand] of BRAND) {
    expr = sql`replace(${expr}, ${sql.lit(placeholder)}, ${sql.lit(brand)})`;
  }
  return expr;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE plans SET title = ${withBrand(sql.ref('title'))}
    WHERE strpos(title, '{BRAND') > 0
  `.execute(db);

  // jsonb правится через текст: плейсхолдеры и фраза — внутри строк JSON, без экранируемых
  // символов, поэтому замена не ломает разметку.
  await sql`
    UPDATE faq_items SET
      question = ${withBrand(sql.ref('question'))},
      answer_blocks = replace(
        ${withBrand(sql`answer_blocks::text`)},
        ${sql.lit(CONTESTS_BEFORE)},
        ${sql.lit(CONTESTS_AFTER)}
      )::jsonb
    WHERE strpos(question, '{BRAND') > 0
      OR strpos(answer_blocks::text, '{BRAND') > 0
      OR strpos(answer_blocks::text, ${sql.lit(CONTESTS_BEFORE)}) > 0
  `.execute(db);
}

export async function down(): Promise<void> {
  // Обратно тексты не возвращаем: плейсхолдеры и фраза о конкурсах — прежние заглушки, а не
  // данные, и после миграции их мог поправить админ.
}
