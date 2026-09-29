import { createHash } from 'node:crypto';
import { documentBodyHtml, escapeHtml } from './markup.ts';

// Страницы лендинга `<APP_DOMAIN>` (PLAN §3 «Лендинг», §8.3 п. 1; этап 5.7; решения заказчика
// 29.09.2026: страницы отдаёт API из БД, лендинг минимальный). Главная — сервис, тариф, что
// даёт подписка, контакты и реквизиты; документы — действующие редакции `legal_documents`.
// Без скриптов; стиль — один инлайн-блок по цветам @tema/ui-tokens, в CSP — его sha256. Тексты —
// наши заглушки до текстов заказчика (TEXTS.md «Лендинг»), реквизиты — ИП, как в документах.

/** Цвета — токены @tema/ui-tokens: фон `gradient-page`, текст `text-strong`/`text-primary`, `accent`. */
export const LANDING_CSS = [
  ':root{color-scheme:light}',
  'html{background:#edf1f7}',
  '*{box-sizing:border-box}',
  'body{margin:0;font-family:-apple-system,BlinkMacSystemFont,system-ui,Roboto,"Segoe UI",sans-serif;color:#202a36;background:linear-gradient(180deg,#f8fafe,#edf1f7) fixed;line-height:1.5}',
  'main{max-width:760px;margin:0 auto;padding:28px 16px 48px}',
  'header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:28px}',
  '.logo{font-weight:900;font-size:24px;letter-spacing:.04em;color:#182232;text-decoration:none}',
  'h1{font-size:32px;line-height:1.15;font-weight:900;color:#182232;margin:0 0 12px}',
  'h2{font-size:21px;line-height:1.25;font-weight:800;color:#182232;margin:28px 0 10px}',
  'p,ul{margin:0 0 12px}',
  'ul{padding-left:22px}',
  '.lead{font-size:18px;color:#526173}',
  '.card{background:#fff;border-radius:26px;box-shadow:0 15px 30px rgba(20,40,80,.08);padding:20px 22px;margin:20px 0}',
  '.card h2{margin-top:0}',
  '.price{font-size:34px;line-height:1.1;font-weight:900;color:#182232}',
  '.price small{font-size:16px;font-weight:800;color:#798594}',
  '.button{display:inline-block;background:#1684fe;color:#fff;text-decoration:none;font-weight:800;border-radius:16px;padding:12px 20px;white-space:nowrap}',
  'a{color:#096fe8}',
  '.muted{color:#7d8997;font-size:14px}',
  'article{margin-bottom:40px}',
  'article h2{font-size:18px}',
  'footer{margin-top:36px;padding-top:16px;border-top:1px solid #eaecf0;font-size:14px;color:#7d8997}',
  'footer a{display:inline-block;margin:0 16px 8px 0}',
].join('');

const STYLE_HASH = createHash('sha256').update(LANDING_CSS, 'utf8').digest('base64');

/** Скриптов нет, стиль — только наш инлайн-блок; встраивать страницы нельзя. */
export const LANDING_CSP = [
  "default-src 'none'",
  `style-src 'sha256-${STYLE_HASH}'`,
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * Реквизиты Исполнителя — те же, что в документах (редакция 2026-09-29.2, миграция
 * 20260929200000; PLAN §19 п. 54). Адрес — без номера квартиры (решение заказчика 29.09.2026).
 */
export const REQUISITES =
  'ИП Козлов Артем Андреевич, ИНН 760401197136, ОГРНИП 321762700015435, адрес: 150014, г. Ярославль, пр-кт Толбухина, д. 19/74, электронная почта: kirillandreevickozlov@yandex.ru';

const NBSP = ' ';

export interface LandingData {
  /** «Подписка ТЕМА». */
  readonly planTitle: string;
  /** Копейки: 49 900 → «499 ₽». */
  readonly priceRub: number;
  readonly priceXtr: number;
  /** «/мес». */
  readonly periodLabel: string;
  readonly periodDays: number;
  /** 0 — бесплатного месяца нет (`trial_days` в админке). */
  readonly trialDays: number;
  /** Оплата звёздами включена (`stars_enabled`). */
  readonly starsEnabled: boolean;
  /** «500+», «10 000+» — как в сообщениях бота (`formatApproxCount`); каталог пуст — `null`. */
  readonly suppliers: string | null;
  readonly products: string | null;
  /** @username поддержки без «@»; нет — только «в боте». */
  readonly supportUsername: string | null;
  /** Бот для кнопки «Открыть в Telegram»; нет (Bot API не ответил) — кнопки нет. */
  readonly botUsername: string | null;
  /** Не индексировать (staging, dev). */
  readonly noindex: boolean;
}

export interface LandingDocument {
  /** Якорь раздела на странице: `offer`, `autopay`, `privacy`, `consent`. */
  readonly anchor: string;
  readonly title: string;
  readonly version: string;
  readonly effectiveFrom: Date;
  readonly body: string;
}

const RUB = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const DATE = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});

const rubles = (kopecks: number) => `${RUB.format(Math.round(kopecks / 100))}${NBSP}₽`;
const date = (value: Date) => DATE.format(value).replace(/\s*г\.$/, '');

function layout(options: {
  readonly title: string;
  readonly description: string;
  readonly noindex: boolean;
  readonly header: string;
  readonly body: string;
}): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${options.noindex ? '<meta name="robots" content="noindex">\n' : ''}<title>${escapeHtml(options.title)}</title>
<meta name="description" content="${escapeHtml(options.description)}">
<style>${LANDING_CSS}</style>
</head>
<body>
<main>
<header>${options.header}</header>
${options.body}
<footer>
<nav><a href="/offer">Публичная оферта</a><a href="/offer#autopay">Условия автоплатежей</a><a href="/privacy">Политика обработки персональных данных</a><a href="/privacy#consent">Согласие на обработку персональных данных</a></nav>
<p>© ТЕМА. ${escapeHtml(REQUISITES)}</p>
</footer>
</main>
</body>
</html>
`;
}

const logo = '<a class="logo" href="/">ТЕМА</a>';

export function landingHtml(data: LandingData): string {
  const bot =
    data.botUsername === null
      ? ''
      : `<a class="button" href="https://t.me/${escapeHtml(data.botUsername)}">Открыть в Telegram</a>`;
  const price = rubles(data.priceRub);
  const stars = data.starsEnabled
    ? ` или ${RUB.format(data.priceXtr)}${NBSP}⭐ при оплате звёздами Telegram`
    : '';
  const trial =
    data.trialDays > 0
      ? `<p>Первые ${data.trialDays}${NBSP}дней — бесплатно, карта не нужна: доступ открывается при первом запуске бота.</p>\n`
      : '';
  const support =
    data.supportUsername === null
      ? ''
      : `, в Telegram — <a href="https://t.me/${escapeHtml(data.supportUsername)}">@${escapeHtml(data.supportUsername)}</a>`;
  const catalog =
    data.suppliers === null || data.products === null
      ? 'Проверенные поставщики'
      : `${escapeHtml(data.suppliers)} проверенных поставщиков и ${escapeHtml(data.products)} товаров`;
  const body = `<h1>Каталог поставщиков в Telegram</h1>
<p class="lead">${catalog}: женская и мужская одежда, детские вещи, товары для дома. Находите товар в приложении и пишите поставщику напрямую в Telegram.</p>
<section class="card">
<h2>${escapeHtml(data.planTitle)}</h2>
<p class="price">${price} <small>${escapeHtml(data.periodLabel)}</small></p>
${trial}<p>Затем — ${price} за ${data.periodDays}${NBSP}дней при оплате картой через ЮKassa${stars}.</p>
<p>Подписка продлевается автоматически. Отключить автопродление можно в любой момент в «Настройках» мини-приложения — доступ сохранится до конца оплаченного периода. Подробно — в <a href="/offer">публичной оферте</a> и <a href="/offer#autopay">условиях автоплатежей</a>.</p>
</section>
<section>
<h2>Что даёт подписка</h2>
<ul><li>список поставщиков с контактами и ассортиментом;</li><li>избранные поставщики;</li><li>закрытый Telegram-канал с новинками.</li></ul>
<p>Каталог товаров открыт и без подписки.</p>
</section>
<section>
<h2>Контакты</h2>
<p>Поддержка — в боте «ТЕМА»: кнопка «Тех поддержка» или команда /paysupport${support}.</p>
<p>${escapeHtml(REQUISITES)}</p>
</section>`;
  return layout({
    title: 'ТЕМА — каталог поставщиков в Telegram',
    description:
      'Проверенные поставщики одежды и товаров для дома в Telegram: каталог, контакты, подписка.',
    noindex: data.noindex,
    header: `${logo}${bot}`,
    body,
  });
}

export function documentsHtml(
  title: string,
  documents: readonly LandingDocument[],
  noindex: boolean,
): string {
  const body = documents
    .map(
      (document) => `<article id="${document.anchor}">
<h1>${escapeHtml(document.title)}</h1>
<p class="muted">Редакция от ${date(document.effectiveFrom)} (${escapeHtml(document.version)})</p>
${documentBodyHtml(document.body)}
</article>`,
    )
    .join('\n');
  return layout({
    title: `${title} — ТЕМА`,
    description: title,
    noindex,
    header: `${logo}<a href="/">На главную</a>`,
    body,
  });
}
