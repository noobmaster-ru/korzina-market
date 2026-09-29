import type { InlineKeyboard } from '@tema/platform';
import type { BotTextKey } from './bot-texts.ts';

// Клавиатуры сообщений бота (PLAN §7.2). Подписи — тексты бота (правятся в админке), состав —
// здесь. `callback_data` кнопок «Профиль» и «Тех поддержка» не меняем: ими пользуются и
// сообщения, отправленные давно.

/**
 * `callback_data` кнопок, на которые отвечает бот (apps/bot). «Обновить ссылку» — с id платежа:
 * `pay_refresh:<payments.id>` (до 64 байт у Telegram).
 */
export const BOT_CALLBACKS = {
  profile: 'profile',
  support: 'support',
  payCard: 'pay_card',
  payRefresh: 'pay_refresh',
} as const;

/** `callback_data` кнопки «🔁 Обновить ссылку» под B5. */
export function payRefreshData(paymentId: string): string {
  return `${BOT_CALLBACKS.payRefresh}:${paymentId}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** id платежа из `pay_refresh:<id>`; `null` — не эта кнопка или кривые данные. */
export function parsePayRefresh(data: string): string | null {
  const prefix = `${BOT_CALLBACKS.payRefresh}:`;
  if (!data.startsWith(prefix)) return null;
  const id = data.slice(prefix.length);
  return UUID.test(id) ? id : null;
}

type TextOf = (key: BotTextKey) => string;

/** «1+2» [9290, 9291]: 📲 Открыть приложение / 👤 Профиль · 🆘 Тех поддержка. */
export function mainKeyboard(text: TextOf, miniAppUrl: string): InlineKeyboard {
  return [
    [{ kind: 'web_app', text: text('button.open_app'), url: miniAppUrl }],
    [
      { kind: 'callback', text: text('button.profile'), data: BOT_CALLBACKS.profile },
      { kind: 'callback', text: text('button.support'), data: BOT_CALLBACKS.support },
    ],
  ];
}

/**
 * Шторка оплаты в Mini App (`?sheet=payment` на главной, решение 11): адрес сборки из
 * MINIAPP_URL с `?v=<build>` сохраняется.
 */
export function paymentSheetUrl(miniAppUrl: string): string {
  const url = new URL(miniAppUrl);
  url.pathname = '/home';
  url.searchParams.set('sheet', 'payment');
  return url.toString();
}

/**
 * B4 [9288] и B8 «автопродление отключено»: по одной кнопке в ряду, видимость — по флагам
 * оплаты в боте (§8.2). «Оплата РФ картой» — callback: бот ответит B5 со ссылкой или B4a с
 * формой (этап 5.2). Stars — url-кнопка со счётом-подпиской (`starsInvoiceUrl`, этап 5.4); счёт
 * не создался — шторка оплаты в Mini App. Флаги выключены — кнопок нет.
 */
export function paymentKeyboard(
  text: TextOf,
  miniAppUrl: string,
  flags: { readonly card: boolean; readonly stars: boolean },
  starsInvoiceUrl?: string,
): InlineKeyboard | undefined {
  const stars =
    starsInvoiceUrl === undefined
      ? {
          kind: 'web_app' as const,
          text: text('button.pay_stars'),
          url: paymentSheetUrl(miniAppUrl),
        }
      : { kind: 'url' as const, text: text('button.pay_stars'), url: starsInvoiceUrl };
  const card = {
    kind: 'callback' as const,
    text: text('button.pay_card'),
    data: BOT_CALLBACKS.payCard,
  };
  const rows: InlineKeyboard = [...(flags.card ? [[card]] : []), ...(flags.stars ? [[stars]] : [])];
  return rows.length > 0 ? rows : undefined;
}

/** B4a: «Заполнить данные» — шторка оплаты в Mini App с формой email и согласий (§7.2). */
export function checkoutFormKeyboard(text: TextOf, miniAppUrl: string): InlineKeyboard {
  return [
    [{ kind: 'web_app', text: text('button.fill_checkout'), url: paymentSheetUrl(miniAppUrl) }],
  ];
}

/** B5 [9289]: «🔁 Обновить ссылку» — новый платёж вместо этого (§8.3 п. 4). */
export function refreshLinkKeyboard(text: TextOf, paymentId: string): InlineKeyboard {
  return [
    [{ kind: 'callback', text: text('button.refresh_link'), data: payRefreshData(paymentId) }],
  ];
}
