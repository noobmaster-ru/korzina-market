// Пути и константы эталонов (PLAN §12.0, §18 п.3).
import { resolve } from 'node:path';

/** packages/ui */
export const PACKAGE_DIR = resolve(import.meta.dirname, '../..');
/** Скриншоты конкурента (исходники, 1170×2532). */
export const SOURCE_DIR = resolve(PACKAGE_DIR, '../../baza_competitor');
/** Эталоны после prepare-refs: sRGB, без статус-бара и хедера Telegram (gitignored). */
export const REF_DIR = resolve(PACKAGE_DIR, 'visual/refs');
/** Картинки для историй, вырезанные из эталонов (gitignored). */
export const FIXTURES_DIR = resolve(PACKAGE_DIR, 'visual/fixtures');
/** Одноразовые результаты сравнений и замеров (gitignored). */
export const OUTPUT_DIR = resolve(PACKAGE_DIR, 'visual/.output');

/** Верх webview в device px исходного скриншота: выше — статус-бар и хедер Telegram. */
export const WEBVIEW_TOP = 376;
/** Размер исходных скриншотов, device px. */
export const SOURCE_WIDTH = 1170;
export const SOURCE_HEIGHT = 2532;

export function sourcePath(id: string): string {
  return resolve(SOURCE_DIR, `IMG_${id}.PNG`);
}

export function refPath(id: string): string {
  return resolve(REF_DIR, `${id}.png`);
}
