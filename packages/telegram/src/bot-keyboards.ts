import type { InlineKeyboard } from '@tema/platform';
import type { BotTextKey } from './bot-texts.ts';

// Клавиатуры сообщений бота (PLAN §7.2). Подписи — тексты бота (правятся в админке), состав —
// здесь. `callback_data` кнопок «Профиль» и «Тех поддержка» не меняем: ими пользуются и
// сообщения, отправленные давно.

/** `callback_data` кнопок, на которые отвечает бот (apps/bot). */
export const BOT_CALLBACKS = { profile: 'profile', support: 'support' } as const;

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
 * B4 [9288]: по одной кнопке в ряду, видимость — по флагам оплаты в боте (§8.2). До этапа 5 обе
 * открывают шторку оплаты в Mini App (решение заказчика 29.09.2026); на этапе 5 «Оплата РФ
 * картой» станет callback-кнопкой → B4a/B5. Флаги выключены — кнопок нет.
 */
export function paymentKeyboard(
  text: TextOf,
  miniAppUrl: string,
  flags: { readonly card: boolean; readonly stars: boolean },
): InlineKeyboard | undefined {
  const url = paymentSheetUrl(miniAppUrl);
  const rows: InlineKeyboard = [
    ...(flags.card ? [[{ kind: 'web_app' as const, text: text('button.pay_card'), url }]] : []),
    ...(flags.stars ? [[{ kind: 'web_app' as const, text: text('button.pay_stars'), url }]] : []),
  ];
  return rows.length > 0 ? rows : undefined;
}
