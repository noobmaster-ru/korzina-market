// E2E Mini App (этап 3, PLAN §18): приложение в dev-сервере Vite с моком Telegram
// (src/platform/dev-env.ts) и подменённым API (e2e/mock-api.ts). Проверяем поведение экранов
// в настоящем браузере — раскладку, прокрутку, переходы; пиксели сверяет стенд (packages/ui,
// §18.3). Браузер — установленный Google Chrome, браузеры Playwright не скачиваем.
import { defineConfig } from '@playwright/test';

/** Не 5173: рядом может работать `pnpm dev`. */
const PORT = 5174;

/**
 * initData для мока Telegram. Подпись не проверяется: API подменён. Поле `signature` нужно
 * tma.js (Bot API 8.0+), иначе мок откажется его разбирать.
 */
export const DEV_INIT_DATA = [
  `user=${encodeURIComponent(JSON.stringify({ id: 1, first_name: 'E2E' }))}`,
  'auth_date=1759040000',
  'signature=ZTJl',
  'hash=0123456789abcdef',
].join('&');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',
    // Кадр эталонов: iPhone, webview 390×719 @3x (§18.3).
    viewport: { width: 390, height: 719 },
    deviceScaleFactor: 3,
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `vite --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/home`,
    env: { VITE_DEV_INIT_DATA: DEV_INIT_DATA },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
