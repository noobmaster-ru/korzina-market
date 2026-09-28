// Картинки для историй Storybook, вырезанные из sRGB-эталонов в device px (@3x): фото товаров,
// плитки, аватары. Контент конкурента в репозиторий не кладём — файлы воспроизводятся
// `pnpm --filter @tema/ui fixtures` в visual/fixtures/<name>.<format> (gitignored).
//
// Рамки измерены `pnpm --filter @tema/ui measure` (row/col по краям) — это внутренняя
// область элемента без рамки 1 px (border-photo/border-gallery), углы скругления в неё
// попадают и снова обрезаются border-radius компонента. Оверлеи, которые рисует компонент
// (сердце, Hot, скидка, подпись плитки), из фикстур стираются (`erase`, visual/lib/inpaint.ts):
// впечатанный оверлей эталона нашёл бы пару в кадре и без компонента. Фото карточек товара
// стирает загрузчик историй (visual/fixtures-manifest/product.ts, по той же функции).
import { fixtures as homeCatalog } from './fixtures-manifest/home-catalog.ts';
import { fixtures as navigation } from './fixtures-manifest/navigation.ts';
import { fixtures as paywall } from './fixtures-manifest/paywall.ts';
import { fixtures as primitivesBadges } from './fixtures-manifest/primitives-badges.ts';
import { fixtures as primitivesControls } from './fixtures-manifest/primitives-controls.ts';
import { fixtures as product } from './fixtures-manifest/product.ts';
import { fixtures as profile } from './fixtures-manifest/profile.ts';
import { fixtures as screensCatalog } from './fixtures-manifest/screens-catalog.ts';
import { fixtures as screensFavorites } from './fixtures-manifest/screens-favorites.ts';
import { fixtures as screensHome } from './fixtures-manifest/screens-home.ts';
import { fixtures as screensInfra } from './fixtures-manifest/screens-infra.ts';
import { fixtures as screensProduct } from './fixtures-manifest/screens-product.ts';
import { fixtures as screensProfile } from './fixtures-manifest/screens-profile.ts';
import { fixtures as screensSuppliers } from './fixtures-manifest/screens-suppliers.ts';
import { fixtures as suppliers } from './fixtures-manifest/suppliers.ts';
import { type EraseShape, tileLabel } from './lib/inpaint.ts';
import type { RectCss } from './lib/types.ts';

export interface FixtureEntry {
  /** Имя файла без расширения: [a-z0-9-]. */
  name: string;
  /** Эталон-источник (ключ refs.manifest.ts). */
  ref: string;
  /** Вырезка, CSS px эталона. */
  rect: RectCss;
  /** По умолчанию png; webp — без потерь (сверка попиксельная). */
  format?: 'png' | 'webp';
  /**
   * Оверлеи эталона, которые компонент рисует сам (бейдж, круг сердца, подпись плитки): стираются
   * из вырезки заливкой по соседям (visual/lib/inpaint.ts). Иначе оверлей эталона всегда находит
   * пару в кадре, и сверка его места ничего не доказывает. CSS px эталона, как `rect`.
   */
  erase?: EraseShape[];
  notes?: string;
}

export function fixtureFileName(entry: FixtureEntry): string {
  return `${entry.name}.${entry.format ?? 'png'}`;
}

/** Фото сетки 9300: 180×219,67 с рамкой 1 px, шаг ряда 306,67, колонки 10 и 200. */
const GRID_PHOTO = { width: 178, height: 217.67 };
/** Плитки главной 9294: 118,67×142,33, x 10 / 135,67 / 261,33, ряд с 365, рамки нет. */
const HOME_TILE = { width: 118.67, height: 142.33 };
/** Плитки каталога 9297: 113,33×136, x 18 / 138,33 / 258,67, ряды 88,33 / 232,33 / 376,33. */
const CATALOG_TILE = { width: 113.33, height: 136 };

const baseFixtures: FixtureEntry[] = [
  {
    name: 'product-grid-1',
    ref: '9300',
    rect: { x: 11, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Рубашка в клетку, 1-я карточка; сердце и точки впечатаны',
  },
  {
    name: 'product-grid-2',
    ref: '9300',
    rect: { x: 201, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Розовая блузка, 2-я карточка',
  },
  {
    name: 'product-grid-3',
    ref: '9300',
    rect: { x: 11, y: 388.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Голубая рубашка, 3-я карточка; бейдж Hot впечатан',
  },
  {
    name: 'product-gallery-1',
    ref: '9301',
    rect: { x: 15, y: 73.67, width: 360, height: 530 },
    format: 'webp',
    notes: 'Главное фото галереи: 362×532 минус рамка 1 px; пилюля точек впечатана',
  },
  {
    name: 'tile-suppliers-home',
    ref: '9294',
    rect: { x: 10, y: 365, ...HOME_TILE },
    erase: tileLabel([{ x: 18.67, y: 373.67, width: 98.67, height: 16.67 }]),
    notes: 'Плитка «Поставщики» на главной; подпись стёрта',
  },
  {
    name: 'tile-promo-home',
    ref: '9294',
    rect: { x: 135.67, y: 365, ...HOME_TILE },
    erase: tileLabel([{ x: 143.67, y: 373.67, width: 51.33, height: 16.67 }]),
    notes: 'Плитка «Акции» на главной; подпись стёрта',
  },
  // Второй ряд главной (515,67–658) снизу закрыт нав-баром (верх 628,67), «Новый Год» —
  // без картинки (заглушка). Остальные плитки — из каталога 9297: там они видны целиком,
  // а размер отличается от главной в 1,047 раза по обеим осям (видимо, та же картинка, cover).
  {
    name: 'tile-suppliers',
    ref: '9297',
    rect: { x: 18, y: 88.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 26, y: 96.33, width: 94.33, height: 16.67 }]),
    notes: 'Плитка «Поставщики» в каталоге; подпись стёрта',
  },
  {
    name: 'tile-promo',
    ref: '9297',
    rect: { x: 138.33, y: 88.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 145.67, y: 96.33, width: 49, height: 16.67 }]),
    notes: 'Плитка «Акции» в каталоге',
  },
  {
    name: 'tile-women',
    ref: '9297',
    rect: { x: 18, y: 232.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 25, y: 240.33, width: 102, height: 16.67 }]),
    notes: 'Плитка «Женщинам»',
  },
  {
    name: 'tile-men',
    ref: '9297',
    rect: { x: 138.33, y: 232.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 146.33, y: 240.33, width: 81.67, height: 16.67 }]),
    notes: 'Плитка «Мужчинам»',
  },
  {
    name: 'tile-kids',
    ref: '9297',
    rect: { x: 258.67, y: 232.33, ...CATALOG_TILE },
    erase: tileLabel([
      { x: 266, y: 240.33, width: 91.33, height: 16.67 },
      { x: 265.67, y: 253, width: 45, height: 16.67 },
    ]),
    notes: 'Плитка «Одежда для детей» (подпись в 2 строки)',
  },
  {
    name: 'tile-shoes',
    ref: '9297',
    rect: { x: 18, y: 376.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 25.33, y: 383.67, width: 47.33, height: 16.67 }]),
    notes: 'Плитка «Обувь»',
  },
  {
    name: 'tile-bags',
    ref: '9297',
    rect: { x: 138.33, y: 376.33, ...CATALOG_TILE },
    erase: tileLabel([{ x: 145.67, y: 384.33, width: 50.33, height: 16.67 }]),
    notes: 'Плитка «Сумки»',
  },
  {
    name: 'tile-hats',
    ref: '9297',
    rect: { x: 258.67, y: 376.33, ...CATALOG_TILE },
    erase: tileLabel([
      { x: 266.67, y: 384.33, width: 74, height: 16.67 },
      { x: 265.67, y: 397.67, width: 50, height: 16.67 },
    ]),
    notes: 'Плитка «Головные уборы» (подпись в 2 строки)',
  },
  {
    name: 'supplier-avatar-square',
    ref: '9314',
    rect: { x: 26, y: 224.33, width: 68.33, height: 68.33 },
    notes: 'Аватар 1-й строки списка поставщиков (ISMAT) без светлой рамки 1 px',
  },
  {
    name: 'supplier-avatar-portrait',
    ref: '9317',
    rect: { x: 33.67, y: 95.33, width: 47.67, height: 68 },
    notes: 'Портретный аватар на странице поставщика (тот же ISMAT) без рамки 1 px',
  },
];

// Группы компонентов этапа 2.2 ведут свои списки в visual/fixtures-manifest/<группа>.ts,
// чтобы параллельная работа не упиралась в один файл.
export const fixturesManifest: FixtureEntry[] = [
  ...baseFixtures,
  ...primitivesBadges,
  ...primitivesControls,
  ...navigation,
  ...homeCatalog,
  ...product,
  ...profile,
  ...suppliers,
  ...screensInfra,
  ...screensHome,
  ...screensCatalog,
  ...screensProduct,
  ...screensFavorites,
  ...screensProfile,
  ...screensSuppliers,
  ...paywall,
];
