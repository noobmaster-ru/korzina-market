// Фикстуры группы «product» (этап 2.2). Формат и правила — visual/fixtures.manifest.ts.
//
// Фото карточек сетки — внутренняя область фото без рамки 1 px, как product-grid-1…3 (9300):
// колонки 10–190 и 200–380 (рамка по x 10–11 / 189–190 и 200–201 / 379–380 — замер `row` на
// 9300, 9318, 9321, 9317), значит внутренняя область — x 11 / 201, ширина 178. Высота фото
// с рамкой ≈219,5 (9300 — 80,67–300,33, 9321 — 152,33–371,67), внутренняя область — 217,67 от
// верхней рамки. Оверлеи (сердце, точки, Hot, скидка) и углы рамки в вырезке впечатаны —
// истории группы стирают их перед показом (PHOTO_OVERLAYS и eraseOverlays ниже).

import type { FixtureEntry } from '../fixtures.manifest.ts';
import { type DevBox, inBox, inpaint } from '../lib/inpaint.ts';
import type { RectCss } from '../lib/types.ts';

/** Внутренняя область фото карточки 180 × 219,5 — как GRID_PHOTO базового манифеста. */
const GRID_PHOTO = { width: 178, height: 217.67 };

export const fixtures: FixtureEntry[] = [
  {
    name: 'product-grid-4',
    ref: '9300',
    rect: { x: 201, y: 388.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Рубашка в полоску, 4-я карточка 9300 (ряд 2: рамка сверху 387,33–388,33)',
  },
  {
    name: 'product-promo-1',
    ref: '9318',
    rect: { x: 11, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Акции», 1-я карточка: мужской костюм; Hot и «-33%» впечатаны',
  },
  {
    name: 'product-promo-2',
    ref: '9318',
    rect: { x: 201, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Акции», 2-я карточка: костюм 3в-1; Hot и «-60%» впечатаны',
  },
  // Второй ряд 9318 ниже, чем у 9300, на 1 px: рамка сверху 388,33–389,33 (строка цены со
  // старой ценой выше — см. ProductCard).
  {
    name: 'product-promo-3',
    ref: '9318',
    rect: { x: 11, y: 389.33, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Акции», 3-я карточка: белый джемпер; Hot и «-87%» впечатаны',
  },
  {
    name: 'product-promo-4',
    ref: '9318',
    rect: { x: 201, y: 389.33, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Акции», 4-я карточка: красный костюм с сердцами; Hot и «-80%» впечатаны',
  },
  // Страница поставщика 9462 (MARELLA, без описания): всё на 42 выше, чем на 9317 — фото
  // с 338,33 (рамка сверху 338,33–339,33).
  {
    name: 'product-supplier-9462-1',
    ref: '9462',
    rect: { x: 11, y: 339.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Страница MARELLA, 1-я карточка: кожаные клёш штаны',
  },
  {
    name: 'product-supplier-9462-2',
    ref: '9462',
    rect: { x: 201, y: 339.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Страница MARELLA, 2-я карточка: шубка',
  },
  // «Аксессуары» категории «Новый Год» [9448]: сетка — как у 9300 (ряд 2: рамка сверху
  // 387,33–388,33).
  {
    name: 'product-acc-1',
    ref: '9448',
    rect: { x: 11, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Аксессуары», 1-я карточка: ёлка',
  },
  {
    name: 'product-acc-2',
    ref: '9448',
    rect: { x: 201, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Аксессуары», 2-я карточка: бархатные шары',
  },
  {
    name: 'product-acc-3',
    ref: '9448',
    rect: { x: 11, y: 388.33, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Аксессуары», 3-я карточка: бант',
  },
  // «Горячие предложения» [9455]: сетка 9300 (ряд 2: рамка сверху 387,33–388,33), у всех Hot.
  {
    name: 'product-hot-1',
    ref: '9455',
    rect: { x: 11, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Горячие предложения», 1-я карточка: молочный костюм; Hot впечатан',
  },
  {
    name: 'product-hot-2',
    ref: '9455',
    rect: { x: 201, y: 81.67, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Горячие предложения», 2-я карточка: серое худи; Hot впечатан',
  },
  {
    name: 'product-hot-3',
    ref: '9455',
    rect: { x: 11, y: 388.33, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Горячие предложения», 3-я карточка: пижамный костюм; Hot впечатан',
  },
  {
    name: 'product-hot-4',
    ref: '9455',
    rect: { x: 201, y: 388.33, ...GRID_PHOTO },
    format: 'webp',
    notes: '«Горячие предложения», 4-я карточка: бежевый пиджак; Hot впечатан',
  },
  {
    name: 'product-fav-1',
    ref: '9321',
    rect: { x: 11, y: 153.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Избранное, 1-я карточка: чёрный спортивный костюм; активное сердце впечатано',
  },
  {
    name: 'product-fav-2',
    ref: '9321',
    rect: { x: 201, y: 153.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Избранное, 2-я карточка: серый костюм на манекене; Hot и сердце впечатаны',
  },
  {
    name: 'product-supplier-1',
    ref: '9317',
    rect: { x: 11, y: 381.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Сетка страницы поставщика (с 380), 1-я карточка: детские костюмы',
  },
  {
    name: 'product-supplier-2',
    ref: '9317',
    rect: { x: 201, y: 381.33, ...GRID_PHOTO },
    format: 'webp',
    notes: 'Сетка страницы поставщика, 2-я карточка: серый трикотаж',
  },
  // Поиск 9319: поля 12, карточки 178 (рамка 12–190 и 200–378, верх 166–167). Фото 176 шириной;
  // снизу с 382,67 — клавиатура, поэтому вырезка до 382 (215 px высоты из ≈215,1).
  {
    name: 'product-search-1',
    ref: '9319',
    rect: { x: 13, y: 167, width: 176, height: 215 },
    format: 'webp',
    notes: 'Поиск «Штаны», 1-я карточка; ниже 300 — нав-бар поверх фото, ниже 382,67 — клавиатура',
  },
  {
    name: 'product-search-2',
    ref: '9319',
    rect: { x: 201, y: 167, width: 176, height: 215 },
    format: 'webp',
    notes: 'Поиск «Штаны», 2-я карточка',
  },
  // Поиск 9459 (без клавиатуры): та же сетка, ряд 2 — фото с 470,33 (шаг рядов 304,33). Фото
  // ряда 2 ниже 628,67 — под нав-баром: вырезка во всю высоту, внутренность фото — под маской.
  ...[
    [13, 167, 'женские трусы'],
    [201, 167, 'комплект топик + трусы'],
    [13, 471.33, 'ряд 2 слева'],
    [201, 471.33, 'ряд 2 справа'],
  ].map(([x, y, what], index) => ({
    name: `product-search-9459-${index + 1}`,
    ref: '9459',
    rect: { x: Number(x), y: Number(y), width: 176, height: 215 },
    format: 'webp' as const,
    notes: `Поиск «Трусы», ${index + 1}-я карточка: ${what}`,
  })),
];

// ── Оверлеи на фото: геометрия эталона и стирание из фикстур ──────────────────────────────────
//
// Фикстура фото вырезана из того же эталона, с которым идёт сверка, вместе с оверлеями. Сверка
// «эталон → кадр» по такой вырезке выполняется всегда: оверлей эталона уже есть в кадре, и
// история проходила, даже когда компонент не рисовал точки или сердце вовсе, а тысячи границ
// фото, совпадающих сами с собой, растворяли сдвиг оверлея на 4 px (ревью этапа 2.2). Поэтому
// истории группы показывают фикстуру без оверлеев:
// - тело пилюли точек делится на затемнение (фактура фото под ним сохраняется), рамка, блик
//   и точки — стираются;
// - у сердца стирается обод (рамка, фаска, кольцо «в избранном»): сквозь стекло подложки видно
//   фото, поэтому середина круга остаётся; бейджи Hot и скидки и углы за скруглением рамки
//   стираются целиком.
// Стёртое место заливается интерполяцией от ближайших уцелевших пикселей по 4 направлениям
// (гладко, без границ): оверлей эталона в кадр больше не попадает, и его границы находят пару
// только у оверлея компонента. Проверка: кадр без PhotoDots, без сердца или Hot, со скруглением
// галереи 12 теперь даёт FAIL (истории PhotoDots, полосы фото ProductCard, ProductGallery).
//
// Геометрия — замер `row`/`col --tol 0` по эталонам (CSS px эталона). Стирание — на пиксели
// фикстуры в device px; ему нужен только этот файл, поэтому его можно перенести и в
// scripts/extract-fixtures.ts (поле `erase` у FixtureEntry) — тогда вырезки будут чистыми сразу.

/** Прямоугольник CSS px эталона со скруглением. */
export interface OverlayBox extends RectCss {
  radius: number;
}

export interface PillOverlay {
  /** Внешний край пилюли вместе с рамкой. */
  box: OverlayBox;
  /** Толщина светлой полосы сверху: рамка 1 + блик 1 (9300: 268,00–270,00). */
  topBand: number;
  /** Точки: общий ряд по y и отрезки по x (текущая — длиннее). Пусто — точки под нав-баром. */
  dots: { y: number; height: number; xs: ReadonlyArray<readonly [number, number]> };
}

export interface PhotoOverlays {
  ref: string;
  /** Фото с рамкой 1 px; фикстура — его внутренняя область с (x + 1; y + 1). */
  photo: OverlayBox;
  /** Круг сердца (охват) и кольцо «в избранном» снаружи круга, CSS px. */
  heart?: { x: number; y: number; size: number; ring: number };
  /** Hot и скидка. */
  badges: readonly OverlayBox[];
  pill?: PillOverlay;
}

/**
 * Затемнение тела пилюли для обратного деления. Замер, а не токен `dots-pill-bg` (0,93), чтобы
 * цвет пилюли в `result.json` сравнивался с эталоном, а не сам с собой: «внутри / снаружи» у
 * верха и низа пилюль на ровных участках фото — медиана 0,95 (934 точки, 13 пилюль; по пилюлям
 * 0,93–0,98).
 */
export const PILL_DARKEN = 0.95;

/** Сердце на фото: Ø35,67 в 9 от внешнего края фото сверху и справа (9300, 9317, 9318, 9321). */
const HEART = 35.67;
/** Кольцо «в избранном» [9321]: 4 px снаружи круга (141,67–145,33 и 181–185 по строке 179,5). */
const HEART_RING = 4;
/** Hot: 62,67 × 25,33…25,67 в 8,33 от левого края фото (visual/fixtures-manifest/primitives-badges.ts). */
const HOT = { width: 62.67, height: 25.67, radius: 12.83 };
/** Скидка: 59,33…61 × 24,67…25 (ширина — по тексту). */
const DISCOUNT = { width: 61, height: 25, radius: 12.5 };

function heartAt(photo: OverlayBox, ring = 0) {
  return { x: photo.x + photo.width - 9 - HEART, y: photo.y + 9, size: HEART, ring };
}

/** Фото карточки 180 × 219,67 (9300: 80,67–300,33), скругление 16. */
function cardPhoto(x: number, y: number, height = 219.67, width = 180): OverlayBox {
  return { x, y, width, height, radius: 16 };
}

/** Пилюля sm/xs/lg: внешний край, полоса сверху 2 и точки — всё замер по эталону. */
function pill(
  box: RectCss,
  dots: { y: number; height: number; xs: ReadonlyArray<readonly [number, number]> },
): PillOverlay {
  return { box: { ...box, radius: box.height / 2 }, topBand: 2, dots };
}

/** Ряды точек: sm — Ø6 (текущая 13), xs — Ø5 (текущая 11,33), lg — Ø7 (текущая 17 × 8). */
const SM_5: ReadonlyArray<readonly [number, number]> = [
  [109.33, 122.33],
  [127.67, 133.67],
  [140, 146],
  [152.33, 158.67],
  [165, 171],
];
const SM_4: ReadonlyArray<readonly [number, number]> = [
  [121.67, 135],
  [140, 146],
  [152.33, 158.67],
  [165, 171],
];
/** Три фотографии [9455, как 9321 и 9462]: пилюля 55,67 (125,33–181). */
const SM_3: ReadonlyArray<readonly [number, number]> = [
  [134, 147.33],
  [152.33, 158.67],
  [165, 171],
];
/** Две фотографии [9448]: пилюля 43,33 (137,67–181), точки — последние две из ряда sm. */
const SM_2: ReadonlyArray<readonly [number, number]> = [
  [146.67, 159.67],
  [165, 171],
];
/** Сдвиг ряда точек на соседнюю колонку (200 − 10 = 190). */
const shift = (xs: ReadonlyArray<readonly [number, number]>, dx: number) =>
  xs.map(([a, b]) => [a + dx, b + dx] as const);

/**
 * Оверлеи фикстур фото группы (и базовых product-grid-1…3, product-gallery-1). Точки — замер
 * `row` по строке через их центр, края пилюли — `row`/`col --tol 0` (9300, 9317, 9318, 9321,
 * 9301); сердце, Hot, скидка — `row`/`col` по кругу и ободку.
 */
export const PHOTO_OVERLAYS: Record<string, PhotoOverlays> = {
  // 9300: ряд 1 — фото с 80,67, пилюли 268,00–291,33; ряд 2 — с 387,33, пилюли 574,67–598,00.
  'product-grid-1': {
    ref: '9300',
    photo: cardPhoto(10, 80.67),
    heart: heartAt(cardPhoto(10, 80.67)),
    badges: [],
    pill: pill(
      { x: 100.33, y: 268, width: 80.67, height: 23.33 },
      { y: 276.67, height: 6, xs: SM_5 },
    ),
  },
  'product-grid-2': {
    ref: '9300',
    photo: cardPhoto(200, 80.67),
    heart: heartAt(cardPhoto(200, 80.67)),
    badges: [],
    pill: pill(
      { x: 290.33, y: 268, width: 80.67, height: 23.33 },
      { y: 276.67, height: 6, xs: shift(SM_5, 190) },
    ),
  },
  'product-grid-3': {
    ref: '9300',
    photo: cardPhoto(10, 387.33),
    heart: heartAt(cardPhoto(10, 387.33)),
    badges: [{ x: 18.33, y: 396, ...HOT }],
    pill: pill({ x: 113, y: 574.67, width: 68, height: 23.33 }, { y: 583.33, height: 6, xs: SM_4 }),
  },
  'product-grid-4': {
    ref: '9300',
    photo: cardPhoto(200, 387.33),
    heart: heartAt(cardPhoto(200, 387.33)),
    badges: [],
    pill: pill(
      { x: 290.33, y: 574.67, width: 80.67, height: 23.33 },
      { y: 583.33, height: 6, xs: shift(SM_5, 190) },
    ),
  },
  // «Акции» 9318, точки xs: пилюли 68 × 19,33 (115–183 / 305–373), ряд 2 на 1 ниже, чем у 9300.
  'product-promo-1': {
    ref: '9318',
    photo: cardPhoto(10, 80.67),
    heart: heartAt(cardPhoto(10, 80.67)),
    badges: [
      { x: 18.33, y: 89, ...HOT },
      { x: 18.33, y: 266.67, ...DISCOUNT },
    ],
    pill: pill(
      { x: 115, y: 272, width: 68, height: 19.33 },
      {
        y: 279,
        height: 5,
        xs: [
          [129.33, 140.67],
          [144, 149],
          [153.33, 158.33],
          [162.67, 167.67],
        ],
      },
    ),
  },
  'product-promo-2': {
    ref: '9318',
    photo: cardPhoto(200, 80.67),
    heart: heartAt(cardPhoto(200, 80.67)),
    badges: [
      { x: 208.33, y: 89, ...HOT },
      { x: 208.33, y: 266.67, ...DISCOUNT },
    ],
    pill: pill(
      { x: 305, y: 272, width: 68, height: 19.33 },
      {
        y: 279,
        height: 5,
        xs: [
          [319.33, 330.67],
          [334, 339],
          [343.33, 348.33],
          [352.67, 357.67],
        ],
      },
    ),
  },
  'product-promo-3': {
    ref: '9318',
    photo: cardPhoto(10, 388.33),
    heart: heartAt(cardPhoto(10, 388.33)),
    badges: [
      { x: 18.33, y: 397, ...HOT },
      { x: 18.33, y: 574.67, ...DISCOUNT },
    ],
    pill: pill(
      { x: 115, y: 579.67, width: 68, height: 19.33 },
      {
        y: 586.67,
        height: 5,
        xs: [
          [124.67, 136],
          [139.33, 144.33],
          [148.67, 153.67],
          [158, 163],
          [167.33, 172.33],
        ],
      },
    ),
  },
  'product-promo-4': {
    ref: '9318',
    photo: cardPhoto(200, 388.33),
    heart: heartAt(cardPhoto(200, 388.33)),
    badges: [
      { x: 208.33, y: 397, ...HOT },
      { x: 208.33, y: 574.67, ...DISCOUNT },
    ],
    pill: pill(
      { x: 305, y: 579.67, width: 68, height: 19.33 },
      {
        y: 586.67,
        height: 5,
        xs: [
          [314.67, 326],
          [329.33, 334.33],
          [338.67, 343.67],
          [348, 353],
          [357.33, 362.33],
        ],
      },
    ),
  },
  // Страница поставщика 9462: на 42 выше 9317 — пилюли 525,67–549; у штанов 4 фото, у шубки 3
  // (пилюля 55,67: 315,33–371).
  'product-supplier-9462-1': {
    ref: '9462',
    photo: cardPhoto(10, 338.33),
    heart: heartAt(cardPhoto(10, 338.33)),
    badges: [],
    pill: pill({ x: 113, y: 525.67, width: 68, height: 23.33 }, { y: 534.67, height: 6, xs: SM_4 }),
  },
  'product-supplier-9462-2': {
    ref: '9462',
    photo: cardPhoto(200, 338.33),
    heart: heartAt(cardPhoto(200, 338.33)),
    badges: [],
    pill: pill(
      { x: 315.33, y: 525.67, width: 55.67, height: 23.33 },
      {
        y: 534.67,
        height: 6,
        xs: [
          [324, 337.33],
          [342.33, 348.67],
          [355, 361],
        ],
      },
    ),
  },
  // «Аксессуары» 9448: сетка 9300; у ёлки и шаров по 2 фото — пилюля 43,33 × 23,33 (137,67 /
  // 327,67), у банта 4 — пилюля 68 (113–181), как у product-grid-3.
  'product-acc-1': {
    ref: '9448',
    photo: cardPhoto(10, 80.67),
    heart: heartAt(cardPhoto(10, 80.67)),
    badges: [],
    pill: pill(
      { x: 137.67, y: 268, width: 43.33, height: 23.33 },
      { y: 276.67, height: 6, xs: SM_2 },
    ),
  },
  'product-acc-2': {
    ref: '9448',
    photo: cardPhoto(200, 80.67),
    heart: heartAt(cardPhoto(200, 80.67)),
    badges: [],
    pill: pill(
      { x: 327.67, y: 268, width: 43.33, height: 23.33 },
      { y: 276.67, height: 6, xs: shift(SM_2, 190) },
    ),
  },
  'product-acc-3': {
    ref: '9448',
    photo: cardPhoto(10, 387.33),
    heart: heartAt(cardPhoto(10, 387.33)),
    badges: [],
    pill: pill({ x: 113, y: 574.67, width: 68, height: 23.33 }, { y: 583.33, height: 6, xs: SM_4 }),
  },
  // «Горячие предложения» 9455: сетка 9300, Hot у всех (8,33 / 8,67 от края фото). У пижамы
  // 2 фото — пилюля 43,33 (137,67–181), у остальных 3 — пилюля 55,67 (125,33 / 315,33–371).
  'product-hot-1': {
    ref: '9455',
    photo: cardPhoto(10, 80.67),
    heart: heartAt(cardPhoto(10, 80.67)),
    badges: [{ x: 18.33, y: 89, ...HOT }],
    pill: pill(
      { x: 125.33, y: 268, width: 55.67, height: 23.33 },
      { y: 276.67, height: 6, xs: SM_3 },
    ),
  },
  'product-hot-2': {
    ref: '9455',
    photo: cardPhoto(200, 80.67),
    heart: heartAt(cardPhoto(200, 80.67)),
    badges: [{ x: 208.33, y: 89, ...HOT }],
    pill: pill(
      { x: 315.33, y: 268, width: 55.67, height: 23.33 },
      { y: 276.67, height: 6, xs: shift(SM_3, 190) },
    ),
  },
  'product-hot-3': {
    ref: '9455',
    photo: cardPhoto(10, 387.33),
    heart: heartAt(cardPhoto(10, 387.33)),
    badges: [{ x: 18.33, y: 396, ...HOT }],
    pill: pill(
      { x: 137.67, y: 574.67, width: 43.33, height: 23.33 },
      { y: 583.33, height: 6, xs: SM_2 },
    ),
  },
  'product-hot-4': {
    ref: '9455',
    photo: cardPhoto(200, 387.33),
    heart: heartAt(cardPhoto(200, 387.33)),
    badges: [{ x: 208.33, y: 396, ...HOT }],
    pill: pill(
      { x: 315.33, y: 574.67, width: 55.67, height: 23.33 },
      { y: 583.33, height: 6, xs: shift(SM_3, 190) },
    ),
  },
  // Избранное 9321: фото 152,33–371,67 (219,33), сердца залиты — с кольцом 4 px.
  'product-fav-1': {
    ref: '9321',
    photo: cardPhoto(10, 152.33, 219.33),
    heart: heartAt(cardPhoto(10, 152.33), HEART_RING),
    badges: [],
    pill: pill(
      { x: 125.33, y: 339.33, width: 55.67, height: 23.33 },
      {
        y: 348,
        height: 6,
        xs: [
          [134, 147.33],
          [152.33, 158.67],
          [165, 171],
        ],
      },
    ),
  },
  'product-fav-2': {
    ref: '9321',
    photo: cardPhoto(200, 152.33, 219.33),
    heart: heartAt(cardPhoto(200, 152.33), HEART_RING),
    badges: [{ x: 208.33, y: 160.67, ...HOT }],
    pill: pill(
      { x: 303, y: 339.33, width: 68, height: 23.33 },
      {
        y: 348,
        height: 6,
        xs: [
          [311.67, 325],
          [330, 336],
          [342.33, 348.67],
          [355, 361],
        ],
      },
    ),
  },
  // Страница поставщика 9317: фото с 380,33, пилюли 567,67–591,00.
  'product-supplier-1': {
    ref: '9317',
    photo: cardPhoto(10, 380.33),
    heart: heartAt(cardPhoto(10, 380.33)),
    badges: [],
    pill: pill(
      { x: 100.33, y: 567.67, width: 80.67, height: 23.33 },
      { y: 576.67, height: 6, xs: SM_5 },
    ),
  },
  'product-supplier-2': {
    ref: '9317',
    photo: cardPhoto(200, 380.33),
    heart: heartAt(cardPhoto(200, 380.33)),
    badges: [],
    pill: pill(
      { x: 303, y: 567.67, width: 68, height: 23.33 },
      {
        y: 576.67,
        height: 6,
        xs: [
          [311.67, 325],
          [330, 336],
          [342.33, 348.67],
          [355, 361],
        ],
      },
    ),
  },
  // Поиск 9319: карточки 178, фото 166–382,67 (низ рамки 382–382,67, дальше клавиатура).
  // Точки — под нав-баром (292,67–366,67); ниже бара видны низ и бока пилюли до 374.
  'product-search-1': {
    ref: '9319',
    photo: cardPhoto(12, 166, 216.67, 178),
    heart: heartAt(cardPhoto(12, 166, 216.67, 178)),
    badges: [],
    pill: pill({ x: 113, y: 350.67, width: 68, height: 23.33 }, { y: 0, height: 0, xs: [] }),
  },
  'product-search-2': {
    ref: '9319',
    photo: cardPhoto(200, 166, 216.67, 178),
    heart: heartAt(cardPhoto(200, 166, 216.67, 178)),
    badges: [],
    pill: pill({ x: 301, y: 350.67, width: 68, height: 23.33 }, { y: 0, height: 0, xs: [] }),
  },
  // Поиск 9459: у 1-й карточки 2 фото — пилюля 138,33–181 × 351–374, у 2-й одно фото (точек
  // нет); пилюли ряда 2 — под нав-баром.
  'product-search-9459-1': {
    ref: '9459',
    photo: cardPhoto(12, 166, 216.67, 178),
    heart: heartAt(cardPhoto(12, 166, 216.67, 178)),
    badges: [],
    pill: pill(
      { x: 138.33, y: 351, width: 42.67, height: 23 },
      {
        y: 359.67,
        height: 6,
        xs: [
          [147, 160],
          [165, 171],
        ],
      },
    ),
  },
  'product-search-9459-2': {
    ref: '9459',
    photo: cardPhoto(200, 166, 216.67, 178),
    heart: heartAt(cardPhoto(200, 166, 216.67, 178)),
    badges: [],
  },
  'product-search-9459-3': {
    ref: '9459',
    photo: cardPhoto(12, 470.33, 216.67, 178),
    heart: heartAt(cardPhoto(12, 470.33, 216.67, 178)),
    badges: [],
  },
  'product-search-9459-4': {
    ref: '9459',
    photo: cardPhoto(200, 470.33, 216.67, 178),
    heart: heartAt(cardPhoto(200, 470.33, 216.67, 178)),
    badges: [],
  },
  // Галерея 9301: рамка 14–376 × 72,67–604,67, скругление 22; пилюля lg 132–258 × 563,67–593,67,
  // открыто второе фото (текущая — вторая).
  'product-gallery-1': {
    ref: '9301',
    photo: { x: 14, y: 72.67, width: 362, height: 532, radius: 22 },
    badges: [],
    pill: pill(
      { x: 132, y: 563.67, width: 126, height: 30 },
      {
        y: 574.67,
        height: 8,
        xs: [
          [145.33, 152.67],
          [165.33, 182.67],
          [195.33, 202.67],
          [216.33, 223.67],
          [237.33, 244.67],
        ],
      },
    ),
  },
};

const DPR = 3;
/**
 * Запас стирания, device px: край сглаживания оверлея и погрешность замера ±1/3 CSS px. У тела
 * пилюли — внутрь (делим только то, что целиком под затемнением), у остального — наружу.
 */
const GROW = 2;

/**
 * Стирает оверлеи эталона из пикселей фикстуры (RGBA, device px, начало — внутренний угол фото
 * `photo` + 1). Меняет `data` на месте.
 */
export function eraseOverlays(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  overlays: PhotoOverlays,
): void {
  const ox = overlays.photo.x + 1;
  const oy = overlays.photo.y + 1;
  const dx = (v: number) => (v - ox) * DPR;
  const dy = (v: number) => (v - oy) * DPR;
  const dev = (b: OverlayBox, grow: number): DevBox => ({
    x0: dx(b.x) - grow,
    y0: dy(b.y) - grow,
    x1: dx(b.x + b.width) + grow,
    y1: dy(b.y + b.height) + grow,
    r: Math.max(b.radius * DPR + grow, 0),
  });
  const mask = new Uint8Array(width * height);
  const each = (b: DevBox, visit: (i: number, cx: number, cy: number) => void) => {
    const xa = Math.max(Math.floor(b.x0), 0);
    const xb = Math.min(Math.ceil(b.x1), width - 1);
    const ya = Math.max(Math.floor(b.y0), 0);
    const yb = Math.min(Math.ceil(b.y1), height - 1);
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        if (inBox(x + 0.5, y + 0.5, b)) visit(y * width + x, x + 0.5, y + 0.5);
      }
    }
  };

  // Углы: всё, что снаружи внутреннего скругления рамки (радиус − 1 px рамки, ещё 1 device px
  // внутрь — край сглаживания дуги), и строки за нижним краем рамки.
  const inner: DevBox = {
    x0: 0,
    y0: 0,
    x1: (overlays.photo.width - 2) * DPR,
    y1: (overlays.photo.height - 2) * DPR,
    r: (overlays.photo.radius - 1) * DPR,
  };
  const innerShrunk: DevBox = { ...inner, r: inner.r - 1 };
  const shrinkCorner = (cx: number, cy: number) => {
    // Внутри скругления с радиусом r − 1 вокруг тех же центров, что у r.
    if (cx > inner.x1 || cy > inner.y1) return false;
    const qx = Math.max(inner.x0 + inner.r - cx, 0, cx - (inner.x1 - inner.r));
    const qy = Math.max(inner.y0 + inner.r - cy, 0, cy - (inner.y1 - inner.r));
    return qx * qx + qy * qy <= innerShrunk.r * innerShrunk.r;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!shrinkCorner(x + 0.5, y + 0.5)) mask[y * width + x] = 1;
    }
  }

  const { pill: p, heart } = overlays;
  if (p) {
    // Тело: внутри рамки (сверху — под полосой рамки и блика) ещё на GROW внутрь — делим на
    // затемнение; полоса между телом и внешним краем + GROW — стираем.
    const outer = dev(p.box, GROW);
    const body: DevBox = {
      x0: dx(p.box.x + 1) + GROW,
      y0: dy(p.box.y + p.topBand) + GROW,
      x1: dx(p.box.x + p.box.width - 1) - GROW,
      y1: dy(p.box.y + p.box.height - 1) - GROW,
      r: Math.max((p.box.radius - 1) * DPR - GROW, 0),
    };
    each(outer, (i, cx, cy) => {
      if (inBox(cx, cy, body)) {
        const j = i * 4;
        for (let k = 0; k < 3; k++) {
          data[j + k] = Math.min(255, Math.round((data[j + k] ?? 0) / PILL_DARKEN));
        }
      } else {
        mask[i] = 1;
      }
    });
    for (const [a, b] of p.dots.xs) {
      const dot = dev(
        { x: a, y: p.dots.y, width: b - a, height: p.dots.height, radius: p.dots.height / 2 },
        GROW,
      );
      each(dot, (i) => {
        mask[i] = 1;
      });
    }
  }
  if (heart) {
    // Только обод: рамка 1 px и линия фаски снизу (2 px внутрь от края круга), кольцо «в избранном»
    // и сглаживание снаружи. Середину не трогаем: подложка сердца — полупрозрачное стекло, сквозь
    // него на эталоне резко видно фото (FavoriteButton.tsx), и в кадре пусть видно то же, что на
    // эталоне. В сверке середина закрыта маской (photoMasks), место круга сверяет обод.
    // Заливка обода — от пикселей по обе стороны (фото снаружи, стекло внутри): резкий шов между
    // заливкой и серединой просвечивал бы сквозь стекло нашей кнопки лишним кольцом.
    const rOut = (heart.size / 2 + heart.ring) * DPR + GROW;
    const rIn = (heart.size / 2 - 2) * DPR - 1;
    const cx = dx(heart.x + heart.size / 2);
    const cy = dy(heart.y + heart.size / 2);
    each({ x0: cx - rOut, y0: cy - rOut, x1: cx + rOut, y1: cy + rOut, r: rOut }, (i, px, py) => {
      if ((px - cx) ** 2 + (py - cy) ** 2 >= rIn * rIn) mask[i] = 1;
    });
  }
  for (const badge of overlays.badges) {
    each(dev(badge, GROW), (i) => {
      mask[i] = 1;
    });
  }
  inpaint(data, width, height, mask);
}

/** Причина маски внутренней области фото — для отчёта сверки. */
export const PHOTO_MASK_REASON =
  'Фото — фикстура из этого же эталона: сама с собой совпадает всегда и растворяет границы ' +
  'оверлеев. Открыты рамка фото с углами и оверлеи ± 6 (сердце, Hot, скидка, точки)';

/** Причина маски середины круга сердца. */
export const HEART_MASK_REASON =
  'Середина сердца на фото: сквозь стекло подложки на эталоне видно фото, а в кадре под нашим ' +
  'стеклом — фото уже под стеклом эталона (фактура теряет контраст, сверять нечем). Место круга ' +
  'сверяет обод, глиф — истории FavoriteButton';

/** Запас вокруг оверлея, который остаётся открытым: сдвиг до 4 px + пояс допуска 2 у маски. */
const HOLE = 6;
/** Отступ маски от внешнего края фото: рамка 1 px и пояс допуска 2 остаются в сверке. */
const EDGE = 4;

/**
 * Маски внутренней области фото карточки или галереи на месте эталона: всё, кроме полосы EDGE
 * вдоль рамки, углов (скругление + HOLE) и оверлеев ± HOLE. Прямоугольники — разбиение по
 * полосам y.
 */
export function photoMasks(
  overlays: PhotoOverlays,
  reason = PHOTO_MASK_REASON,
): Array<RectCss & { reason: string }> {
  const { photo, heart, pill: p } = overlays;
  const x0 = photo.x + EDGE;
  const x1 = photo.x + photo.width - EDGE;
  const y0 = photo.y + EDGE;
  const y1 = photo.y + photo.height - EDGE;
  const corner = photo.radius + HOLE;
  const keeps: RectCss[] = [
    { x: photo.x, y: photo.y, width: corner, height: corner },
    { x: photo.x + photo.width - corner, y: photo.y, width: corner, height: corner },
    { x: photo.x, y: photo.y + photo.height - corner, width: corner, height: corner },
    {
      x: photo.x + photo.width - corner,
      y: photo.y + photo.height - corner,
      width: corner,
      height: corner,
    },
  ];
  const around = (b: RectCss, extra = 0) => {
    keeps.push({
      x: b.x - HOLE - extra,
      y: b.y - HOLE - extra,
      width: b.width + 2 * (HOLE + extra),
      height: b.height + 2 * (HOLE + extra),
    });
  };
  if (heart) around({ x: heart.x, y: heart.y, width: heart.size, height: heart.size }, heart.ring);
  for (const badge of overlays.badges) around(badge);
  if (p) around(p.box);

  const ys = [y0, y1];
  for (const k of keeps) ys.push(k.y, k.y + k.height);
  const bands = [...new Set(ys.filter((y) => y >= y0 && y <= y1))].sort((a, b) => a - b);
  const rects: Array<RectCss & { reason: string }> = [];
  for (let i = 0; i + 1 < bands.length; i++) {
    const top = bands[i] as number;
    const bottom = bands[i + 1] as number;
    // Свободные отрезки по x в этой полосе: [x0, x1] минус открытые области.
    const cut = keeps
      .filter((k) => k.y < bottom && k.y + k.height > top)
      .map((k) => [Math.max(k.x, x0), Math.min(k.x + k.width, x1)] as const)
      .filter(([a, b]) => b > a)
      .sort((a, b) => a[0] - b[0]);
    let from = x0;
    const spans: Array<readonly [number, number]> = [];
    for (const [a, b] of cut) {
      if (a > from) spans.push([from, a]);
      from = Math.max(from, b);
    }
    if (x1 > from) spans.push([from, x1]);
    for (const [a, b] of spans) {
      // Та же полоса по x, что у прямоугольника прямо над ней, — продлеваем его вниз.
      const above = rects.find(
        (r) => r.x === a && r.x + r.width === b && Math.abs(r.y + r.height - top) < 1e-6,
      );
      if (above) above.height = bottom - above.y;
      else rects.push({ x: a, y: top, width: b - a, height: bottom - top, reason });
    }
  }
  if (heart) {
    // Середина круга сердца — крестом из двух прямоугольников внутри обода (углы креста с поясом
    // допуска 2 — в 16,3 от центра при радиусе 17,83): обод остаётся в сверке.
    const cx = heart.x + heart.size / 2;
    const cy = heart.y + heart.size / 2;
    const long = 12.5;
    const short = 7;
    for (const [hw, hh] of [
      [long, short],
      [short, long],
    ] as const) {
      rects.push({
        x: cx - hw,
        y: cy - hh,
        width: 2 * hw,
        height: 2 * hh,
        reason: HEART_MASK_REASON,
      });
    }
  }
  return rects;
}

/** Имя фикстуры из адреса `/fixtures/<name>.webp`. */
function fixtureName(url: string): string | undefined {
  return /\/fixtures\/([a-z0-9-]+)\.webp$/.exec(url)?.[1];
}

const erased = new Map<string, Promise<string>>();

/**
 * Адрес фикстуры без оверлеев (blob: PNG без потерь) — для историй в браузере стенда. Фикстура
 * без записи в PHOTO_OVERLAYS возвращается как есть.
 */
export function erasedFixtureUrl(url: string): Promise<string> {
  const name = fixtureName(url);
  const overlays = name ? PHOTO_OVERLAYS[name] : undefined;
  if (!overlays) return Promise.resolve(url);
  let pending = erased.get(url);
  if (!pending) {
    pending = (async () => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      // Фикстура без ICC-профиля — sRGB, холст тоже sRGB: пиксели читаются без пересчёта.
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
      if (!ctx) throw new Error('Холст 2d недоступен');
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      eraseOverlays(pixels.data, pixels.width, pixels.height, overlays);
      ctx.putImageData(pixels, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error(`Не удалось закодировать ${url}`);
      return URL.createObjectURL(blob);
    })();
    pending.catch(() => erased.delete(url));
    erased.set(url, pending);
  }
  return pending;
}

/** Стёртые фикстуры для набора адресов: `{ исходный адрес → blob: }`. */
export async function erasedFixtureUrls(urls: readonly string[]): Promise<Record<string, string>> {
  const unique = [...new Set(urls)];
  const done = await Promise.all(unique.map(erasedFixtureUrl));
  return Object.fromEntries(unique.map((url, i) => [url, done[i] as string]));
}
