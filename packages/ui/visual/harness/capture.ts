// Захват кадра истории для визуальной сверки (PLAN §18 п.3): Chrome через Playwright при
// 390 × 719 CSS px @3x, снимок вьюпорта обрезается до 1170 × 2156 device px — размера
// эталона после обрезки y < 376 (у 719 CSS px лишний нижний device px).
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  type Page,
} from '@playwright/test';
import { PNG } from 'pngjs';
import { encodePng } from '../lib/image.ts';
import type { RGBAImage } from '../lib/types.ts';
import { DPR, FRAME_DEVICE, VIEWPORT, type VisualParams, type VisualState } from './shared.ts';
import { storyUrl } from './storybook.ts';

/**
 * Контекст браузера для снимков. Не `isMobile`: мобильная эмуляция Chrome включает
 * text autosizing, и он раздувает шрифты. Цветовой профиль sRGB и скрытые скроллбары
 * Playwright задаёт Chrome сам (`--force-color-profile=srgb`, `--hide-scrollbars`).
 */
export const CONTEXT_OPTIONS = {
  viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
  deviceScaleFactor: DPR,
  reducedMotion: 'reduce',
  colorScheme: 'light',
  locale: 'ru-RU',
  timezoneId: 'Europe/Moscow',
} as const satisfies BrowserContextOptions;

/**
 * Флаги Chrome для снимков.
 * - `--force-device-scale-factor=3`: при одной эмуляции `deviceScaleFactor` Chrome раскладывает
 *   страницу в CSS px и привязывает боксы к целым CSS px: блок с top 15,333 рисуется с 45-й
 *   строки, а не с 46-й, и с 15,667 — с 48-й. На эталонах координаты кратны 1/3, так что
 *   ошибка доходила до 1 device px. С флагом раскладка идёт в device px, как на телефоне.
 *   Размер снимка тот же (1170 × 2157).
 * - FractionalScrollOffsets: без него Chrome округляет прокрутку до целых CSS px, а эталоны
 *   сняты с шагом device px (9298 прокручен на 218 px = 72,67).
 */
export const CHROME_ARGS = [
  `--force-device-scale-factor=${DPR}`,
  '--enable-blink-features=FractionalScrollOffsets',
];

/** Установленный Google Chrome (`channel: 'chrome'`): браузеры Playwright не скачиваем. */
export function launchBrowser(): Promise<Browser> {
  return chromium.launch({ channel: 'chrome', args: CHROME_ARGS });
}

export function newCaptureContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext(CONTEXT_OPTIONS);
}

export interface CaptureOptions {
  /** Прокрутка поверх `visual.scrollY` истории, CSS px. */
  scrollY?: number;
  /** Сколько ждать готовности истории, мс. */
  timeoutMs?: number;
}

export interface Capture {
  storyId: string;
  url: string;
  /** Кадр 1170 × 2156, RGBA. */
  image: RGBAImage;
  /** Тот же кадр в PNG — для вложений и файлов. */
  png: Buffer;
  /** `parameters.visual` истории (как их опубликовал декоратор). */
  visual: VisualParams | undefined;
  /** Фактическая прокрутка скролл-контейнера кадра, CSS px. */
  scrollTop: number;
}

/** Ошибка рендера истории, которую показал сам Storybook (исключение, нет такой истории). */
export class StoryRenderError extends Error {
  override name = 'StoryRenderError';
}

function isNavigationRace(error: unknown): boolean {
  // Vite при первом заходе может дооптимизировать зависимости и перезагрузить страницу.
  return (
    error instanceof Error &&
    /Execution context was destroyed|navigation|Target page, context or browser has been closed/i.test(
      error.message,
    ) &&
    !(error instanceof StoryRenderError)
  );
}

async function openStory(page: Page, url: string, timeoutMs: number): Promise<VisualState> {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
      await page.waitForFunction(
        () =>
          window.__STORY_READY__ === true ||
          document.body.classList.contains('sb-show-errordisplay'),
        undefined,
        { timeout: timeoutMs, polling: 100 },
      );
      const outcome = await page.evaluate(() => {
        if (document.body.classList.contains('sb-show-errordisplay')) {
          const text = (selector: string) => document.querySelector(selector)?.textContent ?? '';
          return { error: `${text('#error-message')}\n${text('#error-stack')}`.trim() };
        }
        return { state: window.__VISUAL__ };
      });
      if ('error' in outcome)
        throw new StoryRenderError(outcome.error || 'Storybook: ошибка рендера');
      if (!outcome.state) throw new Error('Декоратор кадра не опубликовал window.__VISUAL__');
      return outcome.state;
    } catch (error) {
      if (attempt < 3 && isNavigationRace(error)) continue;
      throw error;
    }
  }
}

/** Отрезает снимок вьюпорта (1170 × 2157) до размера эталона 1170 × 2156. */
export function cropToFrame(screenshot: Buffer): RGBAImage {
  const src = PNG.sync.read(screenshot);
  if (src.width !== FRAME_DEVICE.width || src.height < FRAME_DEVICE.height) {
    throw new Error(
      `Снимок ${src.width}×${src.height}, ожидался ${FRAME_DEVICE.width}×≥${FRAME_DEVICE.height}` +
        ' (вьюпорт 390×719 при deviceScaleFactor 3)',
    );
  }
  const bytes = FRAME_DEVICE.width * FRAME_DEVICE.height * 4;
  return {
    width: FRAME_DEVICE.width,
    height: FRAME_DEVICE.height,
    data: Buffer.from(src.data.subarray(0, bytes)),
  };
}

/**
 * Открывает историю в изолированном кадре (iframe.html), ждёт `__STORY_READY__`, при
 * необходимости докручивает и снимает кадр. Анимации и каретку глушит сам Playwright.
 */
export async function captureStory(
  page: Page,
  baseUrl: string,
  storyId: string,
  options: CaptureOptions = {},
): Promise<Capture> {
  const url = storyUrl(baseUrl, storyId);
  const timeoutMs = options.timeoutMs ?? 60_000;
  const state = await openStory(page, url, timeoutMs);

  let { scrollTop } = state;
  if (options.scrollY !== undefined) {
    scrollTop = await page.evaluate(async (y) => {
      const scrollTo = window.__VISUAL_SCROLL_TO__;
      if (!scrollTo) throw new Error('Декоратор кадра не опубликовал __VISUAL_SCROLL_TO__');
      return scrollTo(y);
    }, options.scrollY);
  }

  const screenshot = await page.screenshot({
    type: 'png',
    scale: 'device',
    animations: 'disabled',
    caret: 'hide',
    timeout: timeoutMs,
  });
  const image = cropToFrame(screenshot);
  return { storyId, url, image, png: encodePng(image), visual: state.visual, scrollTop };
}
