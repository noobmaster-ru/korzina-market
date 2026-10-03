import { checkTelegramHtml, escapeHtml, type HtmlIssue } from './html.ts';

// Тексты бота (PLAN §7.1, §7.2, §11; TEXTS.md «Бот»). Реестр — в коде: ключ, формат, лимит
// Telegram, допустимые плейсхолдеры, слот баннера и текст по умолчанию. В БД (`bot_texts`)
// лежат только правки админки: нет строки — действует текст отсюда, «Сбросить» в админке
// удаляет правку. Так исправленный здесь текст по умолчанию доходит до всех, кто его не менял.
//
// Тексты по умолчанию — TEXTS.md: конкурент 1 в 1 с брендом «Корзина» и решениями заказчика
// 29.09.2026 по конфликтам (#1–#4); где у конкурента текста нет — наши заглушки (B1, статус
// в триале, без доступа, без автопродления и при неудачном списании, инвайт отдельным
// сообщением, B6 без ссылки, /paysupport, /terms, короткое описание, подписи команд, B4a).
// B2 оплаченной подписки и B6 — 9291 и 9290 (этап 5.1), B2 после отмены автопродления и ответ
// «Тех поддержки» — 9465 и 9466, B5 — 9467 со сроком ссылки «в течение часа» (этап 6: так живёт
// платёж ЮKassa, решение заказчика 30.09.2026); B8 — наши заглушки (этап 5.3).

/** `html` — HTML Telegram (`parse_mode=HTML`); `plain` — как есть (кнопки, профиль, команды). */
export type BotTextFormat = 'html' | 'plain';

/** Разделы страницы «Бот» в админке. */
export type BotTextGroup = 'messages' | 'buttons' | 'profile';

/**
 * Слоты баннеров (`bot_assets`, §12.8): B1, B4 и B6 — 1:1 (1080×1080), B3 — 16:9 (1280×720).
 * У B4 баннер тоже есть: у конкурента он у промо 9287, основы B4 (решение заказчика 29.09.2026);
 * у B6 — «Добро пожаловать в базу!» [9290]. Пока баннер не загружен, сообщение уходит текстом.
 */
export const BOT_BANNERS = {
  b1: { title: 'B1 — первый /start', aspect: '1:1' },
  b3: { title: 'B3 — ответы на частые вопросы', aspect: '16:9' },
  b4: { title: 'B4 — предложение оплатить', aspect: '1:1' },
  b6: { title: 'B6 — оплата произведена успешно', aspect: '1:1' },
} as const satisfies Record<string, { readonly title: string; readonly aspect: '1:1' | '16:9' }>;
export type BotBannerKey = keyof typeof BOT_BANNERS;
export const BOT_BANNER_KEYS = Object.keys(BOT_BANNERS) as BotBannerKey[];

export function isBotBannerKey(key: string): key is BotBannerKey {
  return Object.hasOwn(BOT_BANNERS, key);
}

/** Плейсхолдеры: что подставляет код и пример наибольшей длины для проверки лимитов. */
export const BOT_PLACEHOLDERS = {
  TRIAL_END: { description: 'конец бесплатного месяца, ДД.ММ', sample: '31.12' },
  DAYS: { description: 'целых дней доступа осталось', sample: '365' },
  DATE: {
    description: 'дата и время (UTC), ДД.ММ.ГГГГ ЧЧ:ММ: конец доступа или следующее списание',
    sample: '31.12.2026 23:59',
  },
  SUPPORT: { description: 'username поддержки из «Настроек»', sample: `@${'x'.repeat(32)}` },
  PRICE: { description: 'цена тарифа, «499 ₽/мес»', sample: '99 999 ₽/мес' },
  SUPPLIERS: {
    description: 'поставщиков в каталоге, с округлением вниз («400+»)',
    sample: '999 000+',
  },
  PRODUCTS: {
    description: 'товаров в каталоге, с округлением вниз («10 000+»)',
    sample: '999 000+',
  },
  OFFER_URL: { description: 'ссылка на оферту', sample: `https://${'x'.repeat(40)}.ru/offer` },
  PRIVACY_URL: {
    description: 'ссылка на политику обработки ПД',
    sample: `https://${'x'.repeat(40)}.ru/privacy`,
  },
  INVITE_URL: {
    description: 'одноразовая ссылка в канал',
    sample: `https://t.me/+${'x'.repeat(22)}`,
  },
  PAY_URL: {
    description: 'ссылка на оплату ЮKassa (confirmation_url)',
    sample: `https://yoomoney.ru/checkout/payments/v2/contract?orderId=${'x'.repeat(40)}`,
  },
  AMOUNT: {
    description: 'сумма оплаты и продления, «499 руб.»',
    sample: '99 999,99 руб.',
  },
} as const satisfies Record<string, { readonly description: string; readonly sample: string }>;
export type BotPlaceholder = keyof typeof BOT_PLACEHOLDERS;

export interface BotTextSpec {
  readonly group: BotTextGroup;
  /** Где и когда используется — заголовок в админке. */
  readonly title: string;
  readonly format: BotTextFormat;
  /**
   * Лимит Telegram в символах UTF-16 после подстановки: подпись к фото — 1024, сообщение — 4096,
   * описание бота — 512, короткое — 120, подпись команды — 256. Тексты со слотом баннера
   * ограничены 1024 всегда: баннер могут загрузить позже.
   */
  readonly maxLength: number;
  readonly placeholders: readonly BotPlaceholder[];
  readonly banner?: BotBannerKey;
  /** Простой текст с переносами строк (описания бота); кнопки и команды — одной строкой. */
  readonly multiline?: boolean;
  readonly default: string;
}

const MAIN_KEYBOARD = 'Клавиатура: «Открыть приложение» / «Профиль», «Тех поддержка».';

export const BOT_TEXTS = {
  b1: {
    group: 'messages',
    title: `B1 — первый /start, начался бесплатный месяц (заглушка до текста заказчика). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 1024,
    placeholders: ['TRIAL_END', 'OFFER_URL', 'PRIVACY_URL', 'SUPPORT'],
    banner: 'b1',
    default: [
      '<b>Добро пожаловать в Корзину!</b>',
      '',
      '🎁 Первый месяц — бесплатно: полный доступ к каталогу поставщиков открыт до <b>{TRIAL_END}</b>.',
      '',
      'Находите товары в приложении и пишите поставщикам напрямую в Telegram.',
      '',
      'Возникли вопросы?',
      'Поддержка — {SUPPORT}',
      '',
      'Условия — в <a href="{OFFER_URL}">оферте</a>, обработка данных — в <a href="{PRIVACY_URL}">политике конфиденциальности</a>.',
      '',
      'ОТКРЫВАЙТЕ ПРИЛОЖЕНИЕ ПО КНОПКЕ НИЖЕ ⬇️',
    ].join('\n'),
  },
  'b2.trial': {
    group: 'messages',
    title: `B2 — статус: /start и «Профиль» во время бесплатного месяца (заглушка). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['DAYS', 'DATE'],
    default: [
      'Информация: Статус подписки: ✅ <b>Бесплатный месяц</b>',
      'Дней до окончания подписки: <b>{DAYS}</b>',
      'Доступ открыт до: <b>{DATE}</b> UTC',
      'Автопродление подписки: ❌ <b>Выключено</b>',
    ].join('\n'),
  },
  'b2.inactive': {
    group: 'messages',
    title: `B2 — статус: «Профиль» без доступа (заглушка). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: [],
    default: [
      'Информация: Статус подписки: ❌ <b>Нет активного доступа</b>',
      'Автопродление подписки: ❌ <b>Выключено</b>',
    ].join('\n'),
  },
  'b2.paid': {
    group: 'messages',
    title: `B2 — статус: подписка оплачена, автопродление включено (9291). {DATE} — следующее списание. ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['DAYS', 'DATE'],
    default: [
      'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
      'Дней до окончания подписки: <b>{DAYS}</b>',
      'Дата следующего списания: <b>{DATE}</b> UTC',
      'Автопродление подписки: ✅ <b>Включено</b>',
    ].join('\n'),
  },
  'b2.paid_no_renew': {
    group: 'messages',
    title: `B2 — статус: подписка оплачена, автопродление выключено (9465: даты списания нет — «---»). {DATE} — конец доступа. ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['DAYS', 'DATE'],
    default: [
      'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
      'Дней до окончания подписки: <b>{DAYS}</b>',
      'Дата следующего списания: <b>---</b> UTC',
      'Автопродление подписки: ❌ <b>Выключено</b>',
    ].join('\n'),
  },
  'b2.past_due': {
    group: 'messages',
    title: `B2 — статус: автосписание не прошло, идут повторные попытки (заглушка). {DATE} — следующая попытка. ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['DAYS', 'DATE'],
    default: [
      'Информация: Статус подписки: ⚠️ <b>Не удалось продлить подписку</b>',
      'Дней до окончания подписки: <b>{DAYS}</b>',
      'Следующая попытка списания: <b>{DATE}</b> UTC',
      'Автопродление подписки: ✅ <b>Включено</b>',
    ].join('\n'),
  },
  b3: {
    group: 'messages',
    title: `B3 — FAQ через ≈11 минут после начала бесплатного месяца, один раз (9292–9293). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 1024,
    placeholders: [],
    banner: 'b3',
    default: [
      '<b>Ответы на частые вопросы</b>',
      '',
      '❓ <b>Как оформить заказ?</b>',
      'Корзина — это каталог поставщиков, а не интернет-магазин. Откройте пост, перейдите по ссылке, изучите ассортимент и свяжитесь с поставщиком напрямую. Заказ, оплату и доставку вы согласовываете самостоятельно.',
      '',
      '❓ <b>Подписка разовая?</b>',
      'Нет, подписка ежемесячная. При продлении сохраняется доступ к обновлениям.',
      '',
      '❓ <b>Почему доставка платная?</b>',
      'Корзина не занимается доставкой. Стоимость определяет транспортная компания с учётом веса, объёма, региона и способа отправки.',
      '',
      '❓ <b>Можно ли вернуть товар?</b>',
      'Условия возврата и обмена устанавливает поставщик. Уточняйте их до оплаты.',
      '',
      '❓ <b>Как открыть приложение?</b>',
      'Откройте бот Корзины в Telegram и нажмите кнопку «<b>Приложение</b>» в левом нижнем углу.',
      '',
      '❓ <b>Кто принимает оплату?</b>',
      'Оплата переводится напрямую поставщику. Корзина не участвует в сделке.',
      '',
      '❓ <b>Почему поставщик не отвечает?</b>',
      'Ответ может занять до суток из-за большого количества обращений.',
    ].join('\n'),
  },
  b4: {
    group: 'messages',
    title:
      'B4 — предложение оплатить: доступ закончился или /start без доступа (промо 9288 без скидки). Кнопки оплаты — по флагам в «Настройках».',
    format: 'html',
    maxLength: 1024,
    placeholders: ['PRICE', 'SUPPLIERS', 'PRODUCTS'],
    banner: 'b4',
    default: [
      '<b>Оформи подписку на базу с проверенными поставщиками и начни экономить в 3-5 раз, заказывая вещи без наценки!</b>',
      '',
      '<b>Подписка — {PRICE}</b>',
      '',
      '<b>Что внутри:</b>',
      '✔️ {SUPPLIERS} проверенных поставщиков с лучшими ценами;',
      '✔️ {PRODUCTS} товаров: женская и мужская одежда, детские вещи, товары для дома;',
      '✔️ Удобный Telegram-канал и приложение',
      '✔️ Новые товары, поставщики и подборки каждую неделю',
      '',
      'Подписка окупается уже с первого заказа — дальше вся экономия твоя 💸',
      '',
      'Выбери способ оплаты 👇',
    ].join('\n'),
  },
  b4a: {
    group: 'messages',
    title:
      'B4a — «Оплата РФ картой», но нет email или согласий: форма в шторке оплаты Mini App (заглушка; §7.2, 54-ФЗ). Кнопка «Заполнить данные».',
    format: 'html',
    maxLength: 4096,
    placeholders: [],
    default: [
      '🧾 <b>Заполните данные для чека</b>',
      '',
      'Чек об оплате приходит на email. Укажите его и подтвердите согласия в приложении — кнопка ниже 👇',
    ].join('\n'),
  },
  b5: {
    group: 'messages',
    title:
      'B5 — ссылка на оплату картой (9467): ссылка текстом, условия в раскрывающейся цитате. Кнопка «Обновить ссылку» меняет ссылку в этом же сообщении. Ссылка ЮKassa живёт час (у конкурента — «10 минут»).',
    format: 'html',
    maxLength: 4096,
    placeholders: ['PAY_URL', 'OFFER_URL', 'PRIVACY_URL', 'AMOUNT'],
    default: [
      '🔗 Ссылка для оплаты доступна ниже 🇷🇺 👇',
      '{PAY_URL}',
      '',
      '<blockquote expandable>Данная ссылка действительна в течение часа. Ваш доступ к базе придет в бот после оплаты. Доступ приходит сразу, в случаях большой нагрузки в течение суток. Переходя по ссылке, ты соглашаешься с условиями договора <a href="{OFFER_URL}">оферты</a> и <a href="{PRIVACY_URL}">политикой ОПД.</a> После оплаты я пришлю тебе персональное приглашение в закрытый чат. Оплачивая вы соглашаетесь на ежемесячную подписку. Через 30 дней с вашего счета будет списана сумма в размере {AMOUNT} для продления доступа к базе на следующий месяц. Подписку можно отменить в любой момент.</blockquote>',
    ].join('\n'),
  },
  b6: {
    group: 'messages',
    title: `B6 — оплата прошла, человека нет в канале: ссылка внутри (9290). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 1024,
    placeholders: ['INVITE_URL', 'SUPPORT'],
    banner: 'b6',
    default: [
      '✅ <b>ОПЛАТА ПРОИЗВЕДЕНА УСПЕШНО</b>',
      '',
      'Добро пожаловать в базу!',
      '',
      '🔗 <b>Твоя личная ссылка доступа ниже</b> 👇',
      '',
      '<b>{INVITE_URL}</b>',
      '',
      '(Ссылка действует один раз, если не открывается - проверяйте в поиске среди чатов, напишите «Корзина») ‼️',
      '',
      'Возникли вопросы?',
      'Поддержка — {SUPPORT}',
      '',
      'ОТКРЫВАЙТЕ ПРИЛОЖЕНИЕ ПО КНОПКЕ НИЖЕ ⬇️',
    ].join('\n'),
  },
  'b6.no_link': {
    group: 'messages',
    title: `B6 без ссылки: человек уже в канале или канал выключен (заглушка — 9290 без строк ссылки). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 1024,
    placeholders: ['SUPPORT'],
    banner: 'b6',
    default: [
      '✅ <b>ОПЛАТА ПРОИЗВЕДЕНА УСПЕШНО</b>',
      '',
      'Добро пожаловать в базу!',
      '',
      'Возникли вопросы?',
      'Поддержка — {SUPPORT}',
      '',
      'ОТКРЫВАЙТЕ ПРИЛОЖЕНИЕ ПО КНОПКЕ НИЖЕ ⬇️',
    ].join('\n'),
  },
  'b8.retry': {
    group: 'messages',
    title: `B8 — автосписание не прошло, будет повтор (заглушка; §8.3, мягкий отказ). {DATE} — следующая попытка. ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['DATE'],
    default: [
      '⚠️ <b>Не удалось списать оплату подписки</b>',
      '',
      'Попробуем ещё раз <b>{DATE}</b> UTC — проверьте, что на карте достаточно средств. Доступ к каталогу пока сохраняется.',
    ].join('\n'),
  },
  'b8.stopped': {
    group: 'messages',
    title:
      'B8 — автосписание не прошло окончательно: банк отказал или попытки кончились, автопродление выключено (заглушка; §8.3). Кнопки оплаты — по флагам, как у B4.',
    format: 'html',
    maxLength: 4096,
    placeholders: ['PRICE'],
    default: [
      '❌ <b>Не удалось продлить подписку</b>',
      '',
      'Банк отклонил списание, автопродление отключено. Чтобы вернуть доступ к каталогу, оформите подписку заново — {PRICE} 👇',
    ].join('\n'),
  },
  'stars.conflict': {
    group: 'messages',
    title: `Stars — пользователь снова включил продление подписки звёздами, а подписка с автопродлением уже есть (заглушка; §8.1 «Конфликт провайдеров»): продление звёздами снова отключено. ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: [],
    default: [
      '⚠️ <b>Продление звёздами отключено</b>',
      '',
      'У вас уже есть подписка с автопродлением, поэтому вторую мы не продлеваем. Оплаченный период звёздами сохраняется, лишних списаний не будет.',
    ].join('\n'),
  },
  invite: {
    group: 'messages',
    title:
      'Ссылка в закрытый канал — отдельным сообщением, когда появился доступ (текст из B6, 9290).',
    format: 'html',
    maxLength: 4096,
    placeholders: ['INVITE_URL'],
    default: [
      '🔗 <b>Твоя личная ссылка доступа ниже</b> 👇',
      '',
      '<b>{INVITE_URL}</b>',
      '',
      '(Ссылка действует один раз, если не открывается - проверяйте в поиске среди чатов, напишите «Корзина») ‼️',
    ].join('\n'),
  },
  support: {
    group: 'messages',
    title: `Ответ на кнопку «Тех поддержка» (9466). ${MAIN_KEYBOARD}`,
    format: 'html',
    maxLength: 4096,
    placeholders: ['SUPPORT'],
    default: 'Если у тебя возникли сложности или вопросы, свяжись с нами: {SUPPORT}',
  },
  paysupport: {
    group: 'messages',
    title: 'Ответ на /paysupport — обязательная команда для оплаты звёздами (заглушка).',
    format: 'html',
    maxLength: 4096,
    placeholders: ['SUPPORT'],
    default: 'По вопросам оплаты и возврата напишите в поддержку — {SUPPORT}',
  },
  terms: {
    group: 'messages',
    title: 'Ответ на /terms — документы (заглушка; страницы появятся на этапе 5.7).',
    format: 'html',
    maxLength: 4096,
    placeholders: ['OFFER_URL', 'PRIVACY_URL'],
    default: [
      '<b>Документы Корзины</b>',
      '',
      '• <a href="{OFFER_URL}">Публичная оферта</a>',
      '• <a href="{PRIVACY_URL}">Политика обработки персональных данных</a>',
    ].join('\n'),
  },
  'button.open_app': {
    group: 'buttons',
    title: 'Кнопка Mini App под B1–B3 (9290).',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: '📲 Открыть приложение',
  },
  'button.profile': {
    group: 'buttons',
    title: 'Кнопка «Профиль» — статус подписки (B2).',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: '👤 Профиль',
  },
  'button.support': {
    group: 'buttons',
    title: 'Кнопка «Тех поддержка».',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: '🆘 Тех поддержка',
  },
  'button.pay_card': {
    group: 'buttons',
    title: 'Кнопка оплаты картой под B4 (9288); видна, когда включён флаг ЮKassa в боте.',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: 'Оплата РФ картой 🇷🇺',
  },
  'button.fill_checkout': {
    group: 'buttons',
    title:
      'Кнопка под B4a: открывает шторку оплаты в Mini App с формой данных для чека (заглушка).',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: 'Заполнить данные 🧾',
  },
  'button.refresh_link': {
    group: 'buttons',
    title: 'Кнопка под B5 (9289): новая ссылка на оплату.',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: '🔁 Обновить ссылку',
  },
  'button.pay_stars': {
    group: 'buttons',
    title: 'Кнопка оплаты звёздами под B4 (заглушка); видна, когда включён флаг Stars.',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: 'Оплата звёздами ⭐',
  },
  'profile.description': {
    group: 'profile',
    title: 'Описание бота — «Что умеет этот бот?» до первого /start (9286).',
    format: 'plain',
    multiline: true,
    maxLength: 512,
    placeholders: ['SUPPLIERS'],
    default:
      'Хочешь покупать дешевле, чем на маркетплейсах? Тебя ждёт база из {SUPPLIERS} проверенных поставщиков с лучшими ценами. Всё в Telegram, удобно и без переплат 👇',
  },
  'profile.short_description': {
    group: 'profile',
    title: 'Короткое описание — профиль бота и ссылка на него (решение заказчика 29.09.2026).',
    format: 'plain',
    multiline: true,
    maxLength: 120,
    placeholders: [],
    default: 'Корзина — каталог поставщиков в Telegram. Первый месяц бесплатно.',
  },
  'profile.menu_button': {
    group: 'profile',
    title: 'Кнопка меню Mini App слева от поля ввода (§19 п. 23).',
    format: 'plain',
    maxLength: 64,
    placeholders: [],
    default: 'Приложение',
  },
  'command.start': {
    group: 'profile',
    title: 'Подпись команды /start в меню команд (заглушка).',
    format: 'plain',
    maxLength: 256,
    placeholders: [],
    default: 'Запустить бота',
  },
  'command.paysupport': {
    group: 'profile',
    title: 'Подпись команды /paysupport (заглушка).',
    format: 'plain',
    maxLength: 256,
    placeholders: [],
    default: 'Помощь с оплатой',
  },
  'command.terms': {
    group: 'profile',
    title: 'Подпись команды /terms (заглушка).',
    format: 'plain',
    maxLength: 256,
    placeholders: [],
    default: 'Оферта и политика конфиденциальности',
  },
} as const satisfies Record<string, BotTextSpec>;

export type BotTextKey = keyof typeof BOT_TEXTS;
export const BOT_TEXT_KEYS = Object.keys(BOT_TEXTS) as BotTextKey[];

export function isBotTextKey(key: string): key is BotTextKey {
  return Object.hasOwn(BOT_TEXTS, key);
}

/** Спецификация текста с общим типом (у `BOT_TEXTS` типы литеральные). */
export function botTextSpec(key: BotTextKey): BotTextSpec {
  return BOT_TEXTS[key];
}

/**
 * `{SUPPORT}`, когда контакт поддержки в «Настройках» пуст: текст остаётся связным (наша
 * заглушка, TEXTS.md).
 */
export const SUPPORT_FALLBACK = 'скоро появится';

const PLACEHOLDER = /\{([A-Z][A-Z0-9_]*)\}/g;

/** Значения плейсхолдеров текста: код подставляет только объявленные в спецификации. */
export type BotTextVars = Partial<Record<BotPlaceholder, string>>;

/**
 * Подстановка значений. В HTML значения экранируются: имя пользователя или ссылка не превращаются
 * в разметку. Плейсхолдер без значения — ошибка вызывающего кода: такой текст не отправляем.
 */
export function renderBotText(key: BotTextKey, body: string, vars: BotTextVars): string {
  const spec = botTextSpec(key);
  return body.replace(PLACEHOLDER, (whole, name: string) => {
    if (!(spec.placeholders as readonly string[]).includes(name)) return whole;
    const value = vars[name as BotPlaceholder];
    if (value === undefined) throw new Error(`bot_texts ${key}: нет значения {${name}}`);
    return spec.format === 'html' ? escapeHtml(value) : value;
  });
}

export interface BotTextProblem {
  readonly message: string;
}

/**
 * Проверка текста перед сохранением в админке: плейсхолдеры из спецификации, разметка Telegram
 * и длина — с самыми длинными значениями плейсхолдеров. Пустой список — текст можно сохранять.
 */
export function validateBotText(key: BotTextKey, body: string): BotTextProblem[] {
  const spec = botTextSpec(key);
  const problems: BotTextProblem[] = [];
  if (body.trim() === '') return [{ message: 'текст пустой' }];
  const unknown = new Set<string>();
  for (const [, name] of body.matchAll(PLACEHOLDER)) {
    if (!(spec.placeholders as readonly string[]).includes(name as string))
      unknown.add(name as string);
  }
  for (const name of unknown) {
    problems.push({
      message:
        spec.placeholders.length === 0
          ? `плейсхолдер {${name}} здесь не подставляется — в этом тексте их нет`
          : `плейсхолдер {${name}} здесь не подставляется; можно: ${spec.placeholders.map((p) => `{${p}}`).join(', ')}`,
    });
  }
  const samples = Object.fromEntries(
    spec.placeholders.map((name) => [name, BOT_PLACEHOLDERS[name].sample]),
  ) as BotTextVars;
  const rendered = renderBotText(
    key,
    body.replace(PLACEHOLDER, (whole, name: string) => (unknown.has(name) ? '' : whole)),
    samples,
  );
  let length = rendered.length;
  if (spec.format === 'html') {
    const check = checkTelegramHtml(rendered);
    for (const issue of check.issues) problems.push({ message: htmlIssueMessage(rendered, issue) });
    length = check.text.length;
  } else if (spec.multiline !== true && /[\r\n]/.test(body)) {
    problems.push({ message: 'здесь не бывает переносов строк' });
  }
  if (length > spec.maxLength) {
    problems.push({
      message: `длиннее ${spec.maxLength} символов: ${length} с самыми длинными значениями плейсхолдеров`,
    });
  }
  return problems;
}

function htmlIssueMessage(source: string, issue: HtmlIssue): string {
  const line = source.slice(0, issue.offset).split('\n').length;
  return `строка ${line}: ${issue.message}`;
}

/**
 * Число для рекламных строк — округление вниз, чтобы утверждение оставалось правдой (TEXTS.md,
 * конфликт #2, решение заказчика 29.09.2026): до 10 — как есть, дальше — «30+», «400+», «10 000+».
 */
export function formatApproxCount(count: number): string {
  if (!Number.isFinite(count) || count < 10) return String(Math.max(0, Math.floor(count)));
  const magnitude = count < 1000 ? 10 ** Math.floor(Math.log10(count)) : 1000;
  const rounded = Math.floor(count / magnitude) * magnitude;
  // Разряды — неразрывным пробелом (U+00A0): «10 000+» не разорвётся переносом строки.
  return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, String.fromCharCode(0xa0))}+`;
}
