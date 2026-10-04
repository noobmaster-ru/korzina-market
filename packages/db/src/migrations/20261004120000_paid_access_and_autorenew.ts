import { type Kysely, sql } from 'kysely';

// PLAN §19 п. 65: платный доступ без триала, новое согласие для сохранённой карты.
// Старые документы/согласия и оплаченные подписки не изменяем. Даты завершённых
// триалов сохраняем; действующие заканчиваются при миграции. Worker пересчитает
// access_state и отправит уведомление/отзовёт доступ к каналу обычным обработчиком.
const VERSION = '2026-10-04.paid-access';

function currentBody(body: string, type: string): string {
  let text = body;
  if (type === 'offer') {
    text = text
      .replace('в течение бесплатного или оплаченного периода', 'в течение оплаченного периода')
      .replace(
        /^1\.5\.[^\n]*/m,
        '1.5. Полный Доступ предоставляется после оплаты Подписки. Бесплатный период не предоставляется.',
      )
      .replace(
        /^3\.1\.[^\n]*/m,
        '3.1. Для получения полного Доступа Пользователь оформляет и оплачивает Подписку. Запуск бота или мини-приложения не предоставляет бесплатный Доступ.',
      )
      .replace(' Неиспользованная часть Бесплатного месяца при оплате не сохраняется.', '')
      .replace('в течение бесплатного и оплаченного периода', 'в течение оплаченного периода')
      .replace(
        'до окончания Бесплатного месяца или оплаченного периода',
        'до окончания оплаченного периода',
      );
  }
  if (type === 'privacy')
    text = text.replace('Сервиса, Бесплатного месяца и Подписки', 'Сервиса и Подписки');
  if (type === 'autopay_terms') {
    text = text.replace(
      /^4\.3\.[^\n]*/m,
      '4.3. После отказа списания запрещены до нового явного согласия Пользователя. Пока оплаченный период действует и сохранённая карта пригодна для оплаты, Пользователь может вновь включить Автоплатежи: «Профиль» → «Настройки» → «Включить автопродление», ознакомившись с суммой, периодичностью, датой первого списания и условиями, поставив отдельную отметку согласия и подтвердив включение. Сервис сохраняет новое согласие; прежний отказ остаётся в истории. Включение не создаёт платёж немедленно: первое списание назначается на конец уже оплаченного периода. Если период закончился или карта недействительна, нужно оформить Подписку заново.',
    );
  }
  return text.replaceAll('«Отменить подписку»', '«Выключить автопродление»');
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`UPDATE plans SET trial_days = 0 WHERE trial_days <> 0`.execute(db);
  // Для некорректных будущих начал сбрасываем обе даты, соблюдая парный CHECK.
  await sql`UPDATE users SET trial_started_at = NULL, trial_ends_at = NULL
    WHERE trial_ends_at > now() AND trial_started_at >= now()`.execute(db);
  await sql`UPDATE users SET trial_ends_at = now() WHERE trial_ends_at > now()`.execute(db);
  // Убираем обещание из сохранённых редакторских текстов, а не только из кода.
  await sql`UPDATE bot_texts SET body = ${[
    '<b>Добро пожаловать в Корзину!</b>',
    '',
    'Для полного доступа к каталогу поставщиков оформите платную подписку в приложении.',
    '',
    'Находите товары в приложении и пишите поставщикам напрямую в Telegram.',
    '',
    'Возникли вопросы?',
    'Поддержка — {SUPPORT}',
    '',
    'Условия — в <a href="{OFFER_URL}">оферте</a>, обработка данных — в <a href="{PRIVACY_URL}">политике конфиденциальности</a>.',
    '',
    'ОТКРЫВАЙТЕ ПРИЛОЖЕНИЕ ПО КНОПКЕ НИЖЕ ⬇️',
  ].join('\n')}, updated_at = now() WHERE key = 'b1'`.execute(db);
  await sql`UPDATE bot_texts SET body = 'Корзина — каталог поставщиков в Telegram.', updated_at = now()
    WHERE key = 'profile.short_description'`.execute(db);
  const documents = await sql<{ type: string; title: string; body: string }>`
    SELECT DISTINCT ON (type) type, title, body FROM legal_documents
    WHERE effective_from <= now() ORDER BY type, effective_from DESC, id DESC
  `.execute(db);
  for (const document of documents.rows) {
    await sql`INSERT INTO legal_documents (type, version, title, body, effective_from)
      VALUES (${document.type}, ${VERSION}, ${document.title}, ${currentBody(document.body, document.type)}, now())
      ON CONFLICT (type, version) DO NOTHING`.execute(db);
  }
}

export async function down(): Promise<void> {
  // Бесплатные периоды не возобновляем; принятые редакции документов сохраняем.
}
