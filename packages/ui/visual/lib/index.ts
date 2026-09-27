// Библиотека визуальной сверки (PLAN §18 п.3, этап 2.3). Работает в Node (Playwright-спеки,
// скрипты): эталоны — visual/refs/<id>.png, их готовит `pnpm --filter @tema/ui refs`.
// Координаты везде — CSS px обрезанного эталона ((0,0) — верх webview), картинки — device px @3x.
export { refsManifest } from '../refs.manifest.ts';
export { sampleColor } from './color.ts';
export {
  type ColorMetrics,
  type CompareOptions,
  type CompareResult,
  compareImages,
  DEFAULT_DIFF_THRESHOLD,
  type EdgeMetrics,
} from './compare.ts';
export { DPR, decodePng, encodePng } from './image.ts';
export { OUTPUT_DIR, PACKAGE_DIR, REF_DIR } from './paths.ts';
export { getRefEntry, loadRef } from './refs.ts';
export type { RectCss, RefEntry, RGBAImage } from './types.ts';
