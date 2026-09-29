// Страницы редиректора оплаты `/pay/checkout` (PLAN §8.3 п. 3): открываются во внешнем
// браузере, когда сразу отправить на форму ЮKassa нельзя. Простой HTML без стилей и скриптов:
// CSP Mini App на том же origin (§13.1) инлайн не пропустит. Тексты — наши заглушки до текстов
// заказчика (TEXTS.md, «Редиректор оплаты»).

export type PayPage =
  | 'expired'
  | 'paid'
  | 'already_subscribed'
  | 'form_required'
  | 'unavailable'
  | 'failed';

const PAGES: Record<PayPage, { readonly title: string; readonly text: string }> = {
  expired: {
    title: 'Ссылка устарела',
    text: 'Вернитесь в приложение и нажмите «Оплата РФ картой» ещё раз.',
  },
  paid: {
    title: 'Оплата уже прошла',
    text: 'Доступ откроется в боте. Вернитесь в Telegram.',
  },
  already_subscribed: {
    title: 'Подписка уже оформлена',
    text: 'Автопродление включено, повторно оплачивать не нужно.',
  },
  form_required: {
    title: 'Нужны данные для чека',
    text: 'Вернитесь в приложение и заполните email для чека.',
  },
  unavailable: {
    title: 'Оплата картой временно недоступна',
    text: 'Попробуйте позже или напишите в поддержку.',
  },
  failed: {
    title: 'Не удалось открыть оплату',
    text: 'Попробуйте ещё раз через минуту.',
  },
};

const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** HTML страницы; `backUrl` — ссылка «Вернуться в Telegram» (чат с ботом). */
export function payPageHtml(page: PayPage, backUrl: string | null): string {
  const { title, text } = PAGES[page];
  const back =
    backUrl === null ? '' : `\n<p><a href="${escapeHtml(backUrl)}">Вернуться в Telegram</a></p>`;
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(text)}</p>${back}
</body>
</html>
`;
}
