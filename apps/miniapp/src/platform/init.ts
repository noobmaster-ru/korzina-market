import { telegramColors } from '@tema/ui-tokens';
import {
  init,
  miniApp,
  retrieveLaunchParams,
  retrieveRawInitData,
  swipeBehavior,
  themeParams,
  viewport,
} from '@tma.js/sdk-react';
import { report } from './report.ts';

export interface PlatformInfo {
  /** SDK инициализирован: приложение открыто в Telegram (в dev — и под моком). */
  readonly inTelegram: boolean;
  /** Сырой initData для bootstrap (§6.1). Нет вне Telegram и при запуске без initData. */
  readonly rawInitData: string | undefined;
  /** Клиент Telegram — `tgWebAppPlatform` (android, ios, tdesktop…): разрез RUM (§5.3). */
  readonly client?: string | undefined;
}

export interface MountPlatformOptions {
  /** Сколько ждать ответ клиента на запросы viewport и safe area при монтировании (шаг 2). */
  viewportTimeoutMs?: number;
}

const OUTSIDE_TELEGRAM: PlatformInfo = { inTelegram: false, rawInitData: undefined };

/**
 * Результат последнего launchPlatform(): mountPlatform() без успешного шага 1 SDK не трогает
 * (вне Telegram методы компонентов бросали бы исключения, а ready() некому отправлять).
 */
let launched = false;

/** Шаг выполняется изолированно: сбой одного не мешает остальным и `ready()`. */
function attempt(step: string, fn: () => unknown): void {
  try {
    fn();
  } catch (error) {
    report(step, error);
  }
}

/**
 * Шаг 1 PLAN §5.2 (шаг 0 — инлайн-скрипт в index.html): `init()` и initData. Синхронный:
 * ответов клиента Telegram не ждёт, поэтому bootstrap и первый рендер стартуют сразу.
 *
 * Вызывать до создания роутера: `init()` читает launch params из фрагмента URL и кэширует
 * их в sessionStorage, после чего роутер может менять URL (§5.1).
 */
export function launchPlatform(): PlatformInfo {
  launched = false;
  // Вне Telegram (нет launch params или транспорта) init() бросает исключение.
  try {
    // acceptCustomStyles: false — иначе SDK вставит <style> со стилями Telegram Web через
    // innerHTML, а CSP §13.1 пропускает только стили с известным хешем.
    init({ acceptCustomStyles: false });
  } catch (error) {
    report('init', error);
    return OUTSIDE_TELEGRAM;
  }
  launched = true;
  let rawInitData: string | undefined;
  attempt('retrieveRawInitData', () => {
    rawInitData = retrieveRawInitData();
  });
  let client: string | undefined;
  attempt('retrieveLaunchParams', () => {
    client = retrieveLaunchParams().tgWebAppPlatform;
  });
  return { inTelegram: true, rawInitData, client };
}

/**
 * Шаги 2–7 PLAN §5.2 строго по порядку, после launchPlatform(). Первый рендер их не ждёт
 * (§5.3, FCP/LCP): `viewport.mount` ждёт ответов клиента, и если клиент молчит, рендер
 * стоял бы до таймаута на пустом фоне — нативную заглушку уже снял шаг 0. Приложению
 * результат монтирования не нужен: роутеру хватает PlatformInfo из шага 1, а вёрстка
 * до `bindCssVars` работает на фолбэках CSS.
 *
 * Каждый вызов защищён `isAvailable()`: он проверяет, что мы в Telegram, SDK
 * инициализирован, компонент смонтирован и метод есть в версии клиента. Цель — Mini Apps 7.7+,
 * на старых клиентах недоступные шаги пропускаются (мягкая деградация). Промис никогда
 * не отклоняется: сбои уходят в report().
 *
 * Не используем, как и конкурент: BackButton, Main/SecondaryButton, fullscreen, haptics.
 */
export async function mountPlatform(options: MountPlatformOptions = {}): Promise<void> {
  if (!launched) {
    return;
  }

  // Шаг 2. Монтирование — до вызова методов компонентов.
  attempt('themeParams.mount', () => themeParams.mount.ifAvailable());
  attempt('miniApp.mount', () => miniApp.mount.ifAvailable());
  try {
    if (viewport.mount.isAvailable() && !viewport.isMounted()) {
      await viewport.mount({ timeout: options.viewportTimeoutMs ?? 1500 });
    }
  } catch (error) {
    report('viewport.mount', error);
  }
  attempt('swipeBehavior.mount', () => swipeBehavior.mount.ifAvailable());

  // Шаг 3. Цвет хедера как RGB — с 6.9; более старому клиенту не шлём вовсе.
  attempt('miniApp.setHeaderColor', () => {
    if (miniApp.setHeaderColor.isAvailable() && miniApp.setHeaderColor.supports('rgb')) {
      miniApp.setHeaderColor(telegramColors.header);
    }
  });

  // Шаг 4. Фон webview (6.1) и нижняя панель Android (7.10).
  attempt('miniApp.setBgColor', () => miniApp.setBgColor.ifAvailable(telegramColors.background));
  attempt('miniApp.setBottomBarColor', () =>
    miniApp.setBottomBarColor.ifAvailable(telegramColors.bottomBar),
  );

  // Шаг 5. Без fullscreen: нативный хедер «Закрыть / ⋯» должен быть виден [скрин].
  attempt('viewport.expand', () => viewport.expand.ifAvailable());
  attempt('viewport.bindCssVars', () => {
    // Несмонтированный viewport отдал бы нули: --tg-viewport-height: 0px сломал бы вёрстку.
    // Без переменных CSS работает на фолбэках.
    if (viewport.isMounted() && !viewport.isCssVarsBound()) {
      viewport.bindCssVars.ifAvailable();
    }
  });

  // Шаг 6. Списки, карусели и шторки не сворачивают приложение свайпом вниз (7.7).
  attempt('swipeBehavior.disableVertical', () => swipeBehavior.disableVertical.ifAvailable());

  // Шаг 7. Повторный ready — после монтирования (первый отправил шаг 0).
  attempt('miniApp.ready', () => miniApp.ready.ifAvailable());
}
