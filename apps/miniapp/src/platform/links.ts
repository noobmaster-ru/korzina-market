import {
  retrieveRawInitData,
  openLink as sdkOpenLink,
  openTelegramLink as sdkOpenTelegramLink,
} from '@tma.js/sdk-react';
import { report } from './report.ts';

// Все функции синхронные: их вызывают прямо в обработчике тапа — Android игнорирует
// openLink, если после жеста прошло больше 10 с (§5.2). Результат — удалось ли передать
// ссылку клиенту Telegram.

/** Текущий сырой initData (для bootstrap и его повтора на 401, §6.1). */
export function getRawInitData(): string | undefined {
  try {
    return retrieveRawInitData();
  } catch {
    return undefined;
  }
}

/** Внешняя ссылка во внешнем браузере; Mini App остаётся открытым. */
export function openLink(url: string): boolean {
  if (!sdkOpenLink.isAvailable()) {
    return false;
  }
  try {
    sdkOpenLink(url);
    return true;
  } catch (error) {
    report('openLink', error);
    return false;
  }
}

/** Ссылка t.me внутри Telegram; на iOS Mini App при этом сворачивается [скрин 9304]. */
export function openTelegramLink(url: string): boolean {
  if (!sdkOpenTelegramLink.isAvailable()) {
    return false;
  }
  try {
    sdkOpenTelegramLink(url);
    return true;
  } catch (error) {
    report('openTelegramLink', error);
    return false;
  }
}
