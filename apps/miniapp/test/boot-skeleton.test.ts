import { colors, gradientLayers, gradients, recipes, shadows } from '@tema/ui-tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import {
  APP_STYLES_ATTR,
  BOOT_SKELETON_ID,
  loadAppStyles,
  removeBootSkeleton,
  takeEarlyBootstrap,
} from '../src/shell/boot.ts';
import { APP_STYLES_ATTR as TOOLING_APP_STYLES_ATTR } from '../tooling/deferred-styles.ts';

// Скелетон главной в index.html (§5.3, этап 3.9): цвета — токены §12 (геометрию сверяет
// e2e/boot.spec.ts), стили приложения подключаются до первого рендера, каркас его убирает.

/** `--boot-*` из инлайн-CSS скелетона. */
const vars = new Map(
  [...html.matchAll(/(--boot-[\w-]+):\s*([^;]+);/g)].map(([, name = '', value = '']) => [
    name,
    value.trim(),
  ]),
);

interface HappyDomCssSettings {
  disableCSSFileLoading: boolean;
  handleDisabledFileLoadingAsSuccess: boolean;
}

const gradient = (name: keyof typeof gradients) => gradientLayers(gradients[name]).join(', ');
const inset = (layers: readonly string[]) => layers.map((layer) => `inset ${layer}`).join(', ');

describe('index.html: скелетон главной', () => {
  it.each([
    ['--boot-page', gradient('page')],
    ['--boot-brand-blue', colors['brand-blue']],
    ['--boot-hero-edge', colors['hero-edge']],
    ['--boot-brand-lime', colors['brand-lime']],
    ['--boot-surface', colors.surface],
    ['--boot-icon-search', colors['icon-search']],
    ['--boot-text-placeholder', colors['text-placeholder']],
    ['--boot-skeleton', colors.skeleton],
    ['--boot-nav', gradient('nav')],
    ['--boot-nav-bevel-line', colors['nav-bevel-line']],
    ['--boot-shadow-nav', shadows.nav],
    ['--boot-icon-nav', colors['icon-nav']],
    ['--boot-nav-active', gradient('nav-active')],
    ['--boot-nav-active-inset', inset(recipes['nav-active'].inset ?? [])],
    ['--boot-shadow-glow-nav', shadows['glow-nav']],
  ])('%s — токен §12', (name, token) => {
    expect(vars.get(name)?.toLowerCase()).toBe(token.toLowerCase());
  });

  it('других переменных нет — каждая сверена', () => {
    expect(vars.size).toBe(15);
  });

  it('скелетон — до #root и скрыт от скринридера', () => {
    expect(html.indexOf(`<div id="${BOOT_SKELETON_ID}" aria-hidden="true">`)).toBeGreaterThan(0);
    expect(html.indexOf(`id="${BOOT_SKELETON_ID}"`)).toBeLessThan(html.indexOf('id="root"'));
  });
});

describe('loadAppStyles', () => {
  // happy-dom не качает CSS: `load` (или `error`) — сразу при вставке ссылки.
  const settings = (window as unknown as { happyDOM: { settings: HappyDomCssSettings } }).happyDOM
    .settings;
  beforeEach(() => {
    settings.disableCSSFileLoading = true;
    settings.handleDisabledFileLoadingAsSuccess = true;
  });
  afterEach(() => {
    settings.disableCSSFileLoading = false;
    settings.handleDisabledFileLoadingAsSuccess = false;
    document.head.innerHTML = '';
  });

  it('атрибут preload-ссылки — тот же, что ставит сборка', () => {
    expect(APP_STYLES_ATTR).toBe(TOOLING_APP_STYLES_ATTR);
  });

  it('dev (ссылки нет) — сразу', async () => {
    await expect(loadAppStyles()).resolves.toBeUndefined();
    expect(document.querySelector('link[rel="stylesheet"]')).toBeNull();
  });

  it('вставляет stylesheet по preload (тот же адрес и CORS) и ждёт загрузки', async () => {
    document.head.innerHTML = `<link rel="preload" as="style" crossorigin href="/assets/index-a.css" ${APP_STYLES_ATTR}>`;
    const loaded = vi.fn();
    const link = new Promise<HTMLLinkElement>((resolve) => {
      document.head.addEventListener(
        'load',
        (event) => {
          loaded();
          resolve(event.target as HTMLLinkElement);
        },
        { capture: true, once: true },
      );
    });
    await loadAppStyles();
    expect(loaded).toHaveBeenCalledOnce();
    const stylesheet = await link;
    expect(stylesheet.rel).toBe('stylesheet');
    expect(stylesheet.getAttribute('href')).toBe('/assets/index-a.css');
    expect(stylesheet.getAttribute('crossorigin')).toBe('');
    // Сразу за preload: порядок стилей в <head> тот же, что был бы у ссылки Vite.
    expect(stylesheet.previousElementSibling?.hasAttribute(APP_STYLES_ATTR)).toBe(true);
  });

  it('ошибка загрузки старт не держит', async () => {
    document.head.innerHTML = `<link rel="preload" as="style" href="/assets/index-a.css" ${APP_STYLES_ATTR}>`;
    const preload = document.head.firstElementChild as HTMLLinkElement;
    // Без вставки в документ: happy-dom не пытается загрузить файл, ошибку шлём сами.
    let inserted: Node | undefined;
    vi.spyOn(preload, 'after').mockImplementation((node) => {
      inserted = node as Node;
    });
    const loading = loadAppStyles();
    inserted?.dispatchEvent(new Event('error'));
    await expect(loading).resolves.toBeUndefined();
  });
});

describe('removeBootSkeleton', () => {
  it('убирает скелетон; повторный вызов безопасен', () => {
    document.body.innerHTML = `<div id="${BOOT_SKELETON_ID}"></div><div id="root"></div>`;
    removeBootSkeleton();
    removeBootSkeleton();
    expect(document.getElementById(BOOT_SKELETON_ID)).toBeNull();
    expect(document.getElementById('root')).not.toBeNull();
  });
});

describe('takeEarlyBootstrap', () => {
  it('отдаёт запрос из шага 0 один раз', () => {
    const early = { initData: 'user=1', response: new Promise<Response>(() => undefined) };
    const win = { __temaBootstrap: early } as unknown as Window;
    expect(takeEarlyBootstrap(win)).toBe(early);
    expect(takeEarlyBootstrap(win)).toBeUndefined();
  });
});
