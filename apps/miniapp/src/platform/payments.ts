import { invoice, miniApp } from '@tma.js/sdk-react';
import { report } from './report.ts';

// Оплата в Mini App (PLAN §5.2, §6.2 «Шторка оплаты»; этап 5.5): окно счёта Stars и возврат в
// приложение после оплаты картой во внешнем браузере. Исход окна счёта — только подсказка
// интерфейсу: оплату засчитывает сервер по `successful_payment` (§8.4 п. 3).

/** Чем закрылось окно счёта; `unavailable` — клиент Telegram окно счёта не умеет (до 6.1). */
export type InvoiceResult = 'paid' | 'cancelled' | 'failed' | 'pending' | 'unavailable';

const KNOWN: ReadonlySet<string> = new Set(['paid', 'cancelled', 'failed', 'pending']);

/** Окно оплаты счёта Stars (`invoice.openUrl`, 6.1); ждёт, пока его закроют. */
export async function openInvoice(url: string): Promise<InvoiceResult> {
  if (!invoice.openUrl.isAvailable()) return 'unavailable';
  try {
    const status = await invoice.openUrl(url);
    return KNOWN.has(status) ? (status as InvoiceResult) : 'failed';
  } catch (error) {
    report('invoice.openUrl', error);
    return 'failed';
  }
}

/**
 * Приложение снова на экране: вернулись из внешнего браузера, где платили картой (§6.2). Слушаем
 * и `visibilitychange` страницы, и активность Mini App (`miniApp.isActive`, Telegram 8.0): на
 * части клиентов при уходе в браузер страница остаётся «видимой». Возвращает отписку.
 */
export function onAppResume(listener: () => void): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', onVisibility);
  let stopActive: (() => void) | undefined;
  try {
    stopActive = miniApp.isActive.sub((active, wasActive) => {
      if (active && !wasActive) listener();
    });
  } catch (error) {
    report('miniApp.isActive', error);
  }
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    stopActive?.();
  };
}
