// Цвета «хрома» Telegram для старта Mini App (§5.2, шаги 3–4). Отдельный модуль: приложению
// на старте нужны только они, и остальные токены не попадают в бандл (`sideEffects` пакета —
// только *.css).
// Совпадение с `tg-header` и точками `gradient-page` проверяет test/tokens.test.ts.

/**
 * Цвета, которые Mini App передаёт клиенту Telegram (§12.1). Формат строго `#RRGGBB`:
 * `web_app_set_header_color` с параметром `color` принимает только RGB (Mini Apps 6.9+).
 */
export const telegramColors = {
  /** `tg-header` — нативный хедер «Закрыть / ⋯», `setHeaderColor` (шаг 3) [скрин]. */
  header: '#8CFF8C',
  /** Первая точка `gradient-page` — фон webview, `setBgColor` (шаг 4). */
  background: '#F8FAFE',
  /** Последняя точка `gradient-page` — нижняя панель Android, `setBottomBarColor` (шаг 4). */
  bottomBar: '#EDF1F7',
} as const satisfies Record<string, `#${string}`>;

export type TelegramColor = (typeof telegramColors)[keyof typeof telegramColors];
