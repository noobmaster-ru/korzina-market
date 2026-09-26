// Переменные окружения, которые читает клиентский код (import.meta.env).
interface ImportMetaEnv {
  /**
   * Только dev: сырой initData тестового пользователя для мока Telegram вне клиента.
   * Пишет в apps/miniapp/.env.local скрипт `pnpm --filter @tema/api dev:init-data`.
   * В прод-бандл не попадает: читается только из src/platform/dev-env.ts.
   */
  readonly VITE_DEV_INIT_DATA?: string;
}
