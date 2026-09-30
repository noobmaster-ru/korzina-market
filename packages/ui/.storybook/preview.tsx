// Превью стенда (этап 2.3): каждая история рисуется в кадре-«экране» 390 × 718,67 CSS px —
// это webview Telegram на эталонных скриншотах (§12.0, §18 п.3). Декоратор кадра сообщает
// харнессу визуальной сверки, когда кадр готов к снимку (`window.__STORY_READY__`).
import type { Decorator, Preview } from '@storybook/react-vite';
import { MotionConfig } from 'motion/react';
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import '../src/styles.css';
import {
  FRAME,
  FRAME_ATTR,
  type FrameParams,
  SCROLL_ATTR,
  VIEWPORT,
  type VisualParams,
} from '../visual/harness/shared.ts';

/**
 * Калибровка рендера Chrome на macOS ↔ WebKit на iOS (PLAN §12.3): поправки утилит `type-*` задаёт
 * src/styles.css под `[data-render-calibration="chrome-mac"]`. Атрибут — на <html> (шторки Base UI
 * рендерятся порталом в body, вне кадра) и на кадре. `off` — продукт как есть: так снимаем
 * истории в WebKit и смотрим стенд без компенсации (тулбар «Калибровка рендера»,
 * `&globals=renderCalibration:off` в URL).
 */
const RENDER_CALIBRATION_ATTR = 'data-render-calibration';
const RENDER_CALIBRATIONS = ['chrome-mac', 'off'] as const;
type RenderCalibration = (typeof RENDER_CALIBRATIONS)[number];

function renderCalibration(value: unknown): RenderCalibration {
  return RENDER_CALIBRATIONS.includes(value as RenderCalibration)
    ? (value as RenderCalibration)
    : 'chrome-mac';
}

function applyRenderCalibration(value: RenderCalibration): void {
  document.documentElement.setAttribute(RENDER_CALIBRATION_ATTR, value);
}

// До первого рендера — чтобы и первый кадр, и портал шторки уже были с калибровкой.
applyRenderCalibration('chrome-mac');

/** Сколько ждём одну картинку: ленивая картинка вне кадра не должна вешать снимок. */
const IMAGE_TIMEOUT_MS = 5000;

function frameBackground(background: FrameParams['background']): string {
  switch (background ?? 'page') {
    case 'page':
      // §12.1 `gradient-page`. В кадре он неподвижен; экраны, где градиент прокручивается
      // вместе с контентом (§5.1), рисуют его сами внутри своего скролл-контейнера.
      return 'var(--gradient-page)';
    case 'white':
      return 'var(--color-surface)';
    case 'transparent':
      return 'transparent';
    default:
      return background as string;
  }
}

function withTimeout(promise: Promise<unknown>, ms: number): Promise<unknown> {
  return Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
}

function nextFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
    step(count);
  });
}

/** Картинки кадра: `<img>` и `background-image: url(…)` — декодируем до снимка. */
function pendingImages(root: HTMLElement): Promise<unknown>[] {
  const waits: Promise<unknown>[] = [];
  for (const img of root.querySelectorAll('img')) {
    waits.push(img.decode().catch(() => undefined));
  }
  const urls = new Set<string>();
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg.includes('url(')) continue;
    for (const match of bg.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g)) {
      if (match[2]) urls.add(match[2]);
    }
  }
  for (const url of urls) {
    const img = new Image();
    img.src = url;
    waits.push(img.decode().catch(() => undefined));
  }
  return waits.map((wait) => withTimeout(wait, IMAGE_TIMEOUT_MS));
}

function isScrollable(el: HTMLElement): boolean {
  const { overflowY } = getComputedStyle(el);
  return (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight;
}

/**
 * Скролл-контейнер кадра: явно помеченный `data-visual-scroll` — в кадре или в портале (шторка
 * BottomSheet рендерится в body, вне вьюпорта [9445]), затем скролл-контейнер экранного
 * шаблона — корень TabScreen (`data-tab-screen`, у каждого таба свой, §5.1), иначе первый
 * прокручиваемый элемент сверху вниз — сам «вьюпорт» кадра (история выше кадра) или вложенный.
 */
function findScroller(viewport: HTMLElement): HTMLElement {
  const marked =
    viewport.querySelector<HTMLElement>(`[${SCROLL_ATTR}]`) ??
    viewport.ownerDocument.querySelector<HTMLElement>(`[${SCROLL_ATTR}]`) ??
    viewport.querySelector<HTMLElement>(`[${TAB_SCREEN_ATTR}]`);
  if (marked) return marked;
  if (isScrollable(viewport)) return viewport;
  for (const el of viewport.querySelectorAll<HTMLElement>('*')) {
    if (isScrollable(el)) return el;
  }
  return viewport;
}

/** Дочерний элемент в потоке: он сдвигается ровно на прокрутку (sticky и fixed — нет). */
function flowChild(scroller: HTMLElement): Element | undefined {
  for (const child of scroller.children) {
    const { position } = getComputedStyle(child);
    if (position === 'static' || position === 'relative') return child;
  }
  return undefined;
}

/**
 * Прокручивает и возвращает фактическое смещение контента. `scrollTop` Chrome округляет
 * до целых, а с FractionalScrollOffsets (флаг харнесса) контент сдвигается дробно —
 * поэтому смещение меряем по положению дочернего элемента в потоке.
 */
async function scrollFrame(viewport: HTMLElement, y: number): Promise<number> {
  const scroller = findScroller(viewport);
  const probe = flowChild(scroller);
  scroller.scrollTop = 0;
  const top = probe?.getBoundingClientRect().top;
  scroller.scrollTop = y;
  const offset =
    probe && top !== undefined ? top - probe.getBoundingClientRect().top : scroller.scrollTop;
  await nextFrames(2);
  return Math.round(offset * 1000) / 1000;
}

interface ScreenFrameProps {
  storyId: string;
  calibration: RenderCalibration;
  visual: VisualParams | undefined;
  frame: FrameParams | undefined;
  children: ReactNode;
}

function ScreenFrame({ storyId, calibration, visual, frame, children }: ScreenFrameProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const visualKey = JSON.stringify(visual ?? null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const params = JSON.parse(visualKey) as VisualParams | null;
    let cancelled = false;
    window.__STORY_READY__ = false;
    window.__VISUAL_SCROLL_TO__ = (y) => scrollFrame(viewport, y);

    (async () => {
      await document.fonts.ready;
      await Promise.all(pendingImages(viewport));
      // Картинки могли поменять высоту контента — прокручиваем после них.
      const scrollTop =
        params?.scrollY === undefined
          ? findScroller(viewport).scrollTop
          : await scrollFrame(viewport, params.scrollY);
      await nextFrames(2);
      if (cancelled) return;
      window.__VISUAL__ = { storyId, visual: params ?? undefined, scrollTop };
      window.__STORY_READY__ = true;
    })();

    return () => {
      cancelled = true;
    };
  }, [storyId, visualKey]);

  const frameStyle: CSSProperties = {
    position: 'relative',
    width: FRAME.width,
    height: FRAME.height,
    overflow: 'hidden',
    // Кадр — containing block для position: fixed (BottomNav «bottom 16», §12.5): нижний край
    // кадра 718,67, а не 719 вьюпорта. layout-containment не создаёт слой композитинга.
    contain: 'layout',
    background: frameBackground(frame?.background),
    // Токены — из ../src/styles.css (@tema/ui-tokens/theme.css), он подключён выше.
    fontFamily: 'var(--font-sans)',
    WebkitFontSmoothing: 'antialiased',
  };
  const viewportStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
  };
  const place = visual?.place;

  return (
    <div {...{ [FRAME_ATTR]: storyId, [RENDER_CALIBRATION_ATTR]: calibration }} style={frameStyle}>
      <div data-visual-viewport="" ref={viewportRef} style={viewportStyle}>
        {place ? (
          <div
            data-visual-place=""
            style={{
              position: 'absolute',
              left: place.x,
              top: place.y,
              width: place.width,
              height: place.height,
              // Колонка flex: корень истории — flex-элемент. Строчный (inline-flex) компонент
              // иначе встаёт на базовую линию строки и съезжает по y (IconButton в 15,33
              // рисовался на 15,00), а блочный по-прежнему тянется на ширину `place.width`.
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

const withScreenFrame: Decorator = (Story, context) => {
  const calibration = renderCalibration(context.globals.renderCalibration);
  // Синхронно, до рендера истории: портал шторки читает переменные с <html>.
  applyRenderCalibration(calibration);
  return (
    <ScreenFrame
      storyId={context.id}
      calibration={calibration}
      visual={context.parameters.visual as VisualParams | undefined}
      frame={context.parameters.frame as FrameParams | undefined}
    >
      {/* Анимации Motion — по системной настройке: харнесс снимает с reducedMotion: 'reduce'. */}
      <MotionConfig reducedMotion="user">
        <Story />
      </MotionConfig>
    </ScreenFrame>
  );
};

const preview: Preview = {
  decorators: [withScreenFrame],
  globalTypes: {
    renderCalibration: {
      description: 'Калибровка рендера Chrome ↔ WebKit (PLAN §12.3)',
      toolbar: {
        title: 'Калибровка рендера',
        icon: 'contrast',
        items: [
          { value: 'chrome-mac', title: 'Chrome на macOS → как WebKit на iOS (сверка)' },
          { value: 'off', title: 'Без калибровки (продукт как есть)' },
        ],
        dynamicTitle: true,
      },
    },
  },
  parameters: {
    layout: 'fullscreen',
    viewport: {
      options: {
        telegram: {
          name: `Telegram webview ${VIEWPORT.width}×${VIEWPORT.height}`,
          styles: { width: `${VIEWPORT.width}px`, height: `${VIEWPORT.height}px` },
          type: 'mobile',
        },
      },
    },
    backgrounds: { disable: true },
    controls: { expanded: true },
  },
  initialGlobals: {
    viewport: { value: 'telegram', isRotated: false },
    renderCalibration: 'chrome-mac',
  },
};

export default preview;
