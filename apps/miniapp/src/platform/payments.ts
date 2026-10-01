import { miniApp } from '@tma.js/sdk-react';
import { report } from './report.ts';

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
