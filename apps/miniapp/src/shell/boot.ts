// Старт Mini App до первого рендера React (PLAN §5.3, этап 3.9): скелетон главной в index.html,
// стили приложения, которые не блокируют его отрисовку (tooling/deferred-styles.ts), и bootstrap,
// отправленный инлайн-скриптом до загрузки JS.
import type { EarlyBootstrap } from '../api/client.ts';

/** Скелетон главной в index.html — поверх каркаса, пока экран не получил данные старта. */
export const BOOT_SKELETON_ID = 'boot';

/** Атрибут preload-ссылки на стили приложения (tooling/deferred-styles.ts). */
export const APP_STYLES_ATTR = 'data-app-styles';

/**
 * Подключает стили приложения до первого рендера React: в прод-сборке в HTML только их `preload`,
 * `<link rel="stylesheet">` вставляем здесь и ждём загрузки (обычно файл уже в кэше preload —
 * он меньше JS и запрошен раньше). Ошибка загрузки старт не держит. В dev ссылки нет: стили
 * вставляет Vite.
 */
export function loadAppStyles(doc: Document = document): Promise<void> {
  const preload = doc.querySelector<HTMLLinkElement>(`link[${APP_STYLES_ATTR}]`);
  if (preload === null) {
    return Promise.resolve();
  }
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  // Адрес и режим CORS — как у preload, иначе браузер не возьмёт уже загруженный ответ.
  for (const name of ['crossorigin', 'href']) {
    const value = preload.getAttribute(name);
    if (value !== null) link.setAttribute(name, value);
  }
  const loaded = new Promise<void>((resolve) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });
  preload.after(link);
  return loaded;
}

/** Убирает скелетон: экран под ним уже показан — с данными старта или с ошибкой. */
export function removeBootSkeleton(doc: Document = document): void {
  doc.getElementById(BOOT_SKELETON_ID)?.remove();
}

/** Bootstrap из инлайн-скрипта index.html (шаг 0): забираем один раз. */
export function takeEarlyBootstrap(win: Window = window): EarlyBootstrap | undefined {
  const holder = win as Window & { __temaBootstrap?: EarlyBootstrap };
  const early = holder.__temaBootstrap;
  delete holder.__temaBootstrap;
  return early;
}
