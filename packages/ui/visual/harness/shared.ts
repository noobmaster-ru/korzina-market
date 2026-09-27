// Общее для стенда Storybook и харнесса визуальной сверки (PLAN §18 п.3, этап 2.3):
// параметр историй `visual`, геометрия кадра и флаги готовности, которые декоратор
// (.storybook/preview.tsx) выставляет в `window`, а харнесс (visual/harness/capture.ts) ждёт.
// Здесь только типы и константы без DOM и Node API: файл подключают оба tsconfig пакета.

/**
 * Прямоугольник в CSS px кадра 390×718,67: (0,0) — верх webview, как у обрезанного эталона
 * (y = 376 px оригинала, §12.0). visual/lib реэкспортирует его как свой `RectCss`.
 */
export interface RectCss {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Параметр `parameters.visual` истории. История идёт в сверку, если у неё тег `visual` и `ref`. */
export interface VisualParams {
  /** id эталона из манифеста visual/lib (`'9294'` ↔ IMG_9294). */
  ref?: string;
  /** Область сравнения в координатах кадра; по умолчанию — весь кадр. */
  region?: RectCss;
  /** Маски поверх масок манифеста: бренд, фото, динамика. `reason` — для отчёта и ревью. */
  masks?: Array<RectCss & { reason?: string }>;
  /**
   * Поставить историю абсолютно в точку (x;y) кадра — туда, где компонент стоит на скриншоте;
   * тогда история компонента сравнивается с эталоном экрана по `region`. `width`/`height` —
   * если компонент тянется по родителю (иначе блок сжимается по содержимому). Обёртка —
   * flex-колонка: корень истории блокифицируется и не встаёт на базовую линию строки.
   */
  place?: { x: number; y: number; width?: number; height?: number };
  /** Прокрутка скролл-контейнера кадра перед снимком, CSS px (§18 п.3: для 9298 — 72,7). */
  scrollY?: number;
  /** Допуск расхождения границ, CSS px. По умолчанию 2 — критерий этапа 2 («≤ 1–2 px»). */
  tolCss?: number;
  /** Минимальная доля граничных точек в пределах допуска, в обе стороны. По умолчанию 0,95. */
  minWithinTol?: number;
}

/** Параметр `parameters.frame`: оформление кадра-«экрана» вокруг истории. */
export interface FrameParams {
  /**
   * Фон кадра: `page` — `gradient-page` (по умолчанию), `white`, `transparent`
   * или любое CSS-значение `background` (например, `var(--color-brand-blue)`).
   */
  background?: 'page' | 'white' | 'transparent' | (string & {});
}

/** То, что декоратор публикует в `window.__VISUAL__` для харнесса. */
export interface VisualState {
  storyId: string;
  visual: VisualParams | undefined;
  /** Итоговая прокрутка скролл-контейнера кадра, CSS px (после применения `scrollY`). */
  scrollTop: number;
}

declare global {
  interface Window {
    /** Параметры текущей истории и фактическая прокрутка — выставляет декоратор кадра. */
    __VISUAL__?: VisualState;
    /** `true`, когда история отрисована, картинки декодированы и шрифты готовы. */
    __STORY_READY__?: boolean;
    /**
     * Прокрутить скролл-контейнер кадра на `y` CSS px (как `visual.scrollY`) и вернуть
     * фактическую прокрутку — для `--scroll` харнесса.
     */
    __VISUAL_SCROLL_TO__?: (y: number) => Promise<number>;
  }
}

/** Плотность пикселей эталонов: скриншоты iPhone @3x, CSS px = px / 3 (§12.0). Её же берёт visual/lib. */
export const DPR = 3;

/** Вьюпорт браузера: высота webview 718,67 округлена вверх до целых CSS px. */
export const VIEWPORT = { width: 390, height: 719 } as const;

/** Эталон после обрезки y < 376: 1170 × 2156 device px. */
export const FRAME_DEVICE = { width: 1170, height: 2156 } as const;

/** Кадр в CSS px: 390 × 718,67 (2156 / 3). */
export const FRAME = {
  width: FRAME_DEVICE.width / DPR,
  height: FRAME_DEVICE.height / DPR,
} as const;

/** Допуск и доля по умолчанию для критерия «оверлей расходится ≤ 1–2 px». */
export const DEFAULT_TOL_CSS = 2;
export const DEFAULT_MIN_WITHIN_TOL = 0.95;

/** Тег историй, которые участвуют в визуальной сверке. */
export const VISUAL_TAG = 'visual';

/** Атрибуты разметки кадра: по ним харнесс находит кадр и скролл-контейнер. */
export const FRAME_ATTR = 'data-visual-frame';
export const SCROLL_ATTR = 'data-visual-scroll';
