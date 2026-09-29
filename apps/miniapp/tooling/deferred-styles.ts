import type { Plugin } from 'vite';

/** Атрибут ссылки на стили приложения: по нему их подключает src/shell/boot.ts. */
export const APP_STYLES_ATTR = 'data-app-styles';

const STYLESHEET_RE = /<link\b(?=[^>]*\brel="stylesheet")[^>]*>/g;

/**
 * Стили приложения — `preload` вместо `stylesheet` (PLAN §5.3, этап 3.9): внешний CSS не
 * блокирует первую отрисовку, и скелетон главной (index.html, свой инлайн-CSS) появляется сразу
 * с HTML. Сам `<link rel="stylesheet">` вставляет src/shell/boot.ts до первого рендера React —
 * к этому времени файл обычно уже загружен. Ожидается ровно одна ссылка — CSS входа.
 */
export function deferStylesheet(html: string): string {
  const links = html.match(STYLESHEET_RE) ?? [];
  if (links.length !== 1) {
    throw new Error(`deferred-styles: ожидалась одна ссылка на CSS входа, а их ${links.length}`);
  }
  return html.replace(
    STYLESHEET_RE,
    (link) =>
      `${link.slice(0, -1).replace('rel="stylesheet"', 'rel="preload" as="style"')} ${APP_STYLES_ATTR}>`,
  );
}

export function deferredStyles(): Plugin {
  return {
    name: 'tema:deferred-styles',
    apply: 'build',
    transformIndexHtml: {
      // После того как Vite вставил в HTML ссылки на ассеты сборки.
      order: 'post',
      handler: deferStylesheet,
    },
  };
}
