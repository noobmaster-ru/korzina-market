// Только dev: имитация клиента Telegram, чтобы Mini App открывался в обычном браузере
// (https://app.localhost:8443). main.tsx подключает модуль динамически под
// import.meta.env.DEV — в прод-бандл он не попадает.
import { emitEvent, mockTelegramEnv } from '@tma.js/sdk-react';

// Светлая тема клиента (тёмной темы нет, §19 п. 15); наши цвета — из @tema/ui-tokens.
const THEME = {
  bg_color: '#ffffff',
  secondary_bg_color: '#f0f0f0',
  text_color: '#000000',
  hint_color: '#999999',
  link_color: '#2481cc',
  button_color: '#2481cc',
  button_text_color: '#ffffff',
} as const;

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

/** Настоящий клиент Telegram — есть его транспорт (тот же выбор, что в шаге 0 index.html). */
function hasTelegramTransport(): boolean {
  const w = window as Window & {
    TelegramWebviewProxy?: unknown;
    external?: { notify?: unknown };
  };
  let iframe: boolean;
  try {
    iframe = w.self !== w.top;
  } catch {
    iframe = true;
  }
  return iframe || w.TelegramWebviewProxy !== undefined || typeof w.external?.notify === 'function';
}

/** Отвечает на запросы SDK так, как это сделал бы клиент. */
function handleEvent({ name, params }: { name: string; params: unknown }): void {
  switch (name) {
    case 'web_app_request_theme':
      emitEvent('theme_changed', { theme_params: THEME });
      break;
    case 'web_app_request_viewport':
      emitEvent('viewport_changed', {
        height: window.innerHeight,
        width: window.innerWidth,
        is_expanded: true,
        is_state_stable: true,
      });
      break;
    case 'web_app_request_safe_area':
      emitEvent('safe_area_changed', NO_INSETS);
      break;
    case 'web_app_request_content_safe_area':
      emitEvent('content_safe_area_changed', NO_INSETS);
      break;
    case 'web_app_open_link':
      window.open((params as { url: string }).url, '_blank', 'noopener,noreferrer');
      break;
    case 'web_app_open_tg_link':
      window.open(`https://t.me${(params as { path_full: string }).path_full}`, '_blank');
      break;
    case 'web_app_open_invoice': {
      // Окно счёта Stars: в браузере платить нечем — закрываем сразу с исходом из
      // sessionStorage `tema:dev-invoice-status` (E2E ставит `paid`), иначе «отменено».
      const { slug } = params as { slug: string };
      let status = 'cancelled';
      try {
        status = sessionStorage.getItem('tema:dev-invoice-status') ?? status;
      } catch {
        // sessionStorage недоступен — «отменено».
      }
      setTimeout(() => emitEvent('invoice_closed', { slug, status }), 0);
      break;
    }
    default:
      console.debug('[dev-env] Telegram:', name, params ?? '');
  }
}

/**
 * Ставит мок окружения, если страница открыта не в Telegram. initData берётся из
 * VITE_DEV_INIT_DATA — его пишет `pnpm --filter @tema/api dev:init-data` (подпись тестовым
 * BOT_TOKEN, поэтому API примет его как настоящий).
 */
export function installDevTelegramEnv(): void {
  if (hasTelegramTransport()) {
    return;
  }
  const launchParams = {
    tgWebAppPlatform: 'tdesktop',
    tgWebAppVersion: '9.1',
    tgWebAppThemeParams: THEME,
  };
  const initData = import.meta.env.VITE_DEV_INIT_DATA?.trim();
  if (initData) {
    try {
      mockTelegramEnv({
        launchParams: { ...launchParams, tgWebAppData: initData },
        onEvent: handleEvent,
      });
      return;
    } catch (error) {
      // Например, нет поля signature: tma.js требует его в initData (Bot API 8.0+).
      console.error('[dev-env] VITE_DEV_INIT_DATA не разобрался, мок без initData:', error);
    }
  } else {
    console.warn(
      '[dev-env] VITE_DEV_INIT_DATA не задан — bootstrap не пройдёт. ' +
        'Выполните: pnpm --filter @tema/api dev:init-data',
    );
  }
  mockTelegramEnv({ launchParams, onEvent: handleEvent });
}
