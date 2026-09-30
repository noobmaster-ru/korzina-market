// Размеры компонентов и иконки (PLAN §12.6). CSS px; `≈` из PLAN — в комментариях.
// В разметке — утилиты с `--spacing: 1px` (`size-44`, `h-[51.3px]`).

import type { ColorToken } from './colors.ts';

export const sizes = {
  iconButton: 44,
  /** IconButton 36 — второй размер из состава §12.7. */
  iconButtonSm: 36,
  /** IconButton 42 — ScreenHeader C («Настройки», FAQ); стрелка — `icons.iconButton42`. */
  iconButton42: 42,
  /**
   * Сердце на фото. Замер 9300: круг 145,33–181 × 89,67–125,33 — Ø35,67, от внешнего края фото
   * 9 сверху и 9 справа (на 9319 при карточке 178 — Ø35,33). PLAN: Ø35, 9 сверху и 10 справа.
   * [уточнить] PLAN §12.6.
   */
  photoHeart: { size: 35.67, top: 9, right: 9 },
  /**
   * Замер 9297/9299/9295 (`col --tol 0`): поле с белой рамкой снизу — 52,33, как у IconButton 44
   * (фаска внутри рамки). PLAN «h 51,3» — до конца линии фаски. [уточнить] PLAN §12.6.
   */
  searchField: { height: 52.33 },
  /**
   * Hot в сетке. Замер 9300: 18,33–81 × 396–421,33 — 62,67×25,33 (9318 — до 25,67), отступ 8,33
   * от внешнего края фото. PLAN ≈61×25, отступ 8. [уточнить] PLAN §12.6.
   */
  hotBadge: { width: 62.67, height: 25.33, inset: 8.33 },
  /** Малый Hot в карусели «Горячих» [9326]: 50,67×21, в 7 от внешнего края фото (§12.5 ≈50×20). */
  hotBadgeSm: { width: 50.67, height: 21, inset: 7 },
  /**
   * Замер 9296 (строка y 239, `--tol 0`): трек 133×44 с рамкой 1 `segment-border`, поле 3,
   * сегменты 61 через 3 — 1 + 3 + 61 + 3 + 61 + 3 + 1 = 133; ползунок 61×36. PLAN: трек 132×44,
   * `padding 4; gap 5; columns 60px 60px` (сумма даёт 133). [уточнить] PLAN §12.6.
   */
  segmentedControl: {
    track: { width: 133, height: 44 },
    padding: 3,
    gap: 3,
    columns: [61, 61],
    item: { width: 61, height: 36 },
  },
  /** ProfileCard h 94: аватар 60 (r 20), чипы h 26. */
  profileCard: { height: 94, avatar: 60, avatarRadius: 20, chipHeight: 26 },
  /** SettingsList: строки по 73, иконбокс 42. */
  settingsList: { rowHeight: 73, iconbox: 42 },
  /**
   * HeroFavButton — без подложки, белое сердце (`icons.heroFav`). Замер 9294: сердце — Lucide
   * `heart` 32,33 со штрихом 3 (внешний контур высотой 26,94, линия 4,04); счётчик — белая пилюля
   * 23,33×19,33 в кольце 1,33 `hero-counter-fg`, в (12,33; 6,67) от угла сердца. PLAN: heart 22,
   * stroke 3,5, счётчик Ø23. [уточнить] PLAN §12.6.
   */
  heroFavButton: {
    icon: 32.33,
    strokeWidth: 3,
    counter: { width: 23.33, height: 19.33, ring: 1.33, x: 12.33, y: 6.67 },
  },
  /** FavoriteButton в списке поставщиков: Ø42, иконка — `icons.favoriteButton`; активное — `recipe-favorite-btn-active`. */
  favoriteButton: { size: 42, icon: 21 },
  /**
   * Радио сортировки Ø22: выкл. — кольцо 2px, вкл. — кольцо 7px и центр Ø8 цвета фона (замер 9320:
   * 356–364; PLAN «≈7,5»).
   */
  radio: { size: 22, offRing: 2, onRing: 7, onCenter: 8 },
  /** DiscountBadge: высота 25, ширина по тексту 59,33–60,67 [9318] (PLAN ≈60×25). */
  discountBadge: { width: 60, height: 25 },
  /** Ширина по тексту: «Оплачен» 73 [9305], «Неактивен» 86,33 [9327]. */
  statusChip: { width: 73, height: 29 },
  /** Замер 9305: 166,67×44 (PLAN 167×44). */
  secondaryButton: { width: 166.67, height: 44 },
  /** Замер 9317: 105,33×38 (PLAN 105×38), ширина по содержимому. */
  backPill: { width: 105.33, height: 38 },
  /**
   * Подпись CategoryTile масштабируется с плиткой [9294 ×1,047 к 9297]: шрифт и отступы — доли
   * ширины плитки (`cqw`, плитка — контейнер): шрифт 14 / 113,33, отступ сверху 6,6 / 113,33,
   * по бокам 8 / 113,33. В каталоге это `tile` 14/1.05 (§12.3). [уточнить] PLAN §12.3.
   */
  categoryTileLabel: { fontCqw: 12.353, paddingTopCqw: 5.82, paddingXCqw: 7.06 },
  /** Ручка шторки 42×5 [9303]. */
  sheetHandle: { width: 42, height: 5 },
} as const satisfies Record<string, number | Record<string, unknown>>;

export interface PhotoDotsVariant {
  /** Ø неактивной точки. */
  readonly dot: number;
  /** Активная точка — пилюля ширина × высота. */
  readonly active: { readonly width: number; readonly height: number };
  /** Зазор между точками. */
  readonly gap: number;
  /**
   * Подложка-пилюля: высота, ширина (если постоянная; иначе — по числу точек) и поля с рамкой.
   */
  readonly pill: {
    readonly width?: number;
    readonly height: number;
    readonly paddingX?: number;
  };
  /** От внутреннего края рамки фото. */
  readonly position: {
    readonly right?: number;
    readonly bottom: number;
    readonly centered?: true;
  };
}

/**
 * PhotoDots (§12.6). Пилюля — затемнение `dots-pill-bg`, рамка 1px `dots-pill-border` и под
 * ней блик 1px того же цвета (`inset-shadow-dots-pill`): светлая полоса сверху 2px.
 */
export const photoDots = {
  /**
   * Сетка товаров [9300, 9317, 9321]. Замер: точки лежат в пилюле (по PLAN её нет) — по числу
   * точек: 5 — 80,67, 4 — 68, 3 — 55,67; высота 23,33 (полоса сверху 268,00–270,00, рамка снизу
   * 290,33–291,33). Точки Ø6, зазор 6,5 (PLAN 6,7), текущая 13×6 (PLAN 13×5,3); поля с рамкой —
   * 9 до текущей, 10 после последней; снизу 8 и справа 8 от внутреннего края рамки фото
   * (PLAN «снизу 7,7»). [уточнить] PLAN §12.6.
   */
  sm: {
    dot: 6,
    active: { width: 13, height: 6 },
    gap: 6.5,
    pill: { height: 23.33, paddingX: 9 },
    position: { right: 8, bottom: 8 },
  },
  /**
   * «Акции» [9318] — точки мельче, пилюля постоянной ширины 68×19,33 и с 4, и с 5 точками, точки
   * по центру; справа 6, снизу 8. Точки Ø5, зазор 4,33, текущая 11,33×5. В PLAN варианта нет;
   * от чего зависит вид — по скриншотам не понять [уточнить].
   */
  xs: {
    dot: 5,
    active: { width: 11.33, height: 5 },
    gap: 4.33,
    pill: { width: 68, height: 19.33 },
    position: { right: 6, bottom: 8 },
  },
  /**
   * Галерея товара [9301]: пилюля 132–258 × 563,67–593,67 — 126×30 (PLAN 126×29), по центру,
   * низ — 10 до внутреннего края рамки (PLAN «снизу 11» — до внешнего); точки Ø7, зазор 14,
   * текущая 17×8, поля 12,5 с рамкой. [уточнить] PLAN §12.6.
   */
  lg: {
    dot: 7,
    active: { width: 17, height: 8 },
    gap: 14,
    pill: { width: 126, height: 30, paddingX: 12.5 },
    position: { bottom: 10, centered: true },
  },
  /**
   * Рамка пилюли 1px: на тёмном фото боковая и нижняя линии — ровно 3 device px (9300: 180–181;
   * 9301: 257–258). PLAN «1–1,5px». [уточнить]
   */
  pillBorder: 1,
} as const satisfies {
  sm: PhotoDotsVariant;
  xs: PhotoDotsVariant;
  lg: PhotoDotsVariant;
  pillBorder: number;
};

/** Иконки — Lucide, stroke 2, скруглённые концы (§12.6). */
export const iconStroke = { width: 2, linecap: 'round', linejoin: 'round' } as const;

export interface IconSpec {
  /** Имена Lucide (kebab-case, как в `lucide-react` 1.x). */
  readonly names: readonly string[];
  /** `size`, CSS px. */
  readonly size: number;
  /** `strokeWidth`, если не 2. */
  readonly strokeWidth?: number;
  /** Цвет, если PLAN его задаёт: токен colors.ts (в CSS — `text-<токен>`). */
  readonly color?: ColorToken;
  readonly note?: string;
}

/** Таблица иконок §12.6 + иконки из описаний компонентов. Знаки ₽ и ₸ — глифы шрифта. */
export const icons = {
  nav: { names: ['layout-grid', 'house', 'heart', 'user-round'], size: 28 },
  /**
   * Кнопки 44 и поиск. Штрих — замер, а не stroke 2 из §12.6: на 9295, 9300, 9301 и 9314
   * ядро линии 2 CSS px плюс по краю AA-пиксель с покрытием ≈0,52 — всего ≈2,35 px (7 device px).
   * Так же толще лупа в поиске 9294. [уточнить] внести в PLAN §12.6.
   */
  button44: {
    names: ['arrow-left', 'arrow-up-down', 'heart', 'search'],
    size: 24,
    strokeWidth: 2.33,
  },
  /** Сердце на фото — глиф как в списке: 21, штрих 2,67 (см. `favoriteButton`). */
  photoHeart: { names: ['heart'], size: 21, strokeWidth: 2.67 },
  /**
   * ♡ на стекле в карусели «Горячих» [9326]: глиф 15,67×13,67, штрих ≈1,8 px — Lucide `heart` 17
   * со штрихом 2,5. В §12.6 размера нет [уточнить].
   */
  favGlass: { names: ['heart'], size: 17, strokeWidth: 2.5 },
  iconbox: { names: ['settings', 'circle-help', 'coins'], size: 22 },
  /** «Все товары» в боксе 64. */
  allProducts: { names: ['package'], size: 32 },
  chevron: { names: ['chevron-right'], size: 20 },
  contactRow: { names: ['message-circle'], size: 28 },
  /**
   * Замер 9302/9317: охват message-circle 23×23, store 23×22 (у 26 в кадре — 24×24 и 24×23) —
   * 25. PLAN 26. [уточнить] PLAN §12.6.
   */
  supplierAction: { names: ['message-circle', 'store'], size: 25 },
  chip: { names: ['badge-check'], size: 14 },
  /** Малый Hot в карусели [9326]: охват 8×10,33 — 12, как в PLAN. */
  hot: { names: ['flame'], size: 12 },
  /**
   * Hot в сетке [9300]: охват глифа 9,33×12,33 — ровно Lucide `flame` 14 со штрихом 2 (у 12 —
   * 8×10,5). PLAN 12. [уточнить] PLAN §12.6.
   */
  hotMd: { names: ['flame'], size: 14 },
  /**
   * Замер 9305/9327: охват `calendar-days` 14,33×15,67, `clock` 15,67 — size 17,33 (у 18 — 15
   * и 16,5); на 9327 то же, а не «≈16». PLAN 18. [уточнить] PLAN §12.6.
   */
  settingsRow: {
    names: ['calendar-days', 'clock', 'refresh-cw'],
    size: 17.33,
  },
  /**
   * `coins` в иконбоксе 38 CurrencyCard [9296]: охват 18,67×18,67 — size 20 (у 22 из
   * `iconbox` — 20,2). [уточнить] PLAN §12.6.
   */
  currencyIconbox: { names: ['coins'], size: 20 },
  /**
   * Пилюли блоков главной, белые: `star` — «ТОП товары недели» [9451] (охват 15 × 14,33 —
   * size 17, у 18 — 16), `package` — «ТОП поставщики недели» [9453].
   */
  homeSectionBadge: { names: ['star', 'package'], size: 17, color: 'white' },
  /** Шеврон в строке заголовка блока главной [9451, 9453]: охват 8 × 14. */
  homeSectionChevron: { names: ['chevron-right'], size: 24 },
  /**
   * Замер 9305: охват `shield-check` 14,33×17,67 — size 19,33 (у 20 — 15×18,3). PLAN 20.
   * [уточнить] PLAN §12.6.
   */
  noteCard: { names: ['shield-check'], size: 19.33 },
  accordion: { names: ['chevron-down', 'chevron-up'], size: 20 },
  filters: { names: ['sliders-horizontal'], size: 18 },
  /** Плейсхолдер аватара поставщика; цвет — `text-primary`. */
  supplierAvatarPlaceholder: { names: ['store'], size: 24, color: 'text-primary' },
  /** Кнопка «Избранное» на странице поставщика [9317] — 25, как `supplierAction` (PLAN 26). */
  supplierFavorite: { names: ['heart'], size: 25 },
  /**
   * HeroFavButton: белое сердце без подложки. Замер 9294 — 32,33 со штрихом 3 (см.
   * `sizes.heroFavButton`); PLAN 22 / 3,5. [уточнить] PLAN §12.6.
   */
  heroFav: { names: ['heart'], size: 32.33, strokeWidth: 3, color: 'white' },
  /**
   * FavoriteButton в списке поставщиков и на фото: охват глифа 19,67×17 [9314, 9316, 9322, 9300,
   * 9317, 9321], штрих ≈2,33 px — Lucide `heart` 21 со штрихом 2,67 (у 22 со штрихом 2 — 20,2×17,4
   * и 1,83). PLAN 22. [уточнить] PLAN §12.6.
   */
  favoriteButton: { names: ['heart'], size: 21, strokeWidth: 2.67 },
  /**
   * BackPill [9317]: охват глифа 16×16, штрих 2 — `arrow-left` 24 (в §12.6 размера нет).
   */
  backPill: { names: ['arrow-left'], size: 24 },
  /**
   * IconButton 42 в ScreenHeader C (§12.6): стрелка «≈20», `#233044` (токен `icon-button-42`).
   * Замер 9305/9306: охват стрелки ≈14,1 CSS px и штрих ≈1,73 — это size 21 при stroke 2
   * (14,0 и 1,75); у size 20 — 13,3 и 1,67. [уточнить] внести в PLAN §12.6.
   */
  iconButton42: { names: ['arrow-left'], size: 21, color: 'icon-button-42' },
  /**
   * Галочка в круге шторки «Автопродление отключено» [9443]: охват 23,67×17,33 (183,67–207,33 ×
   * 419,67–437), штрих ≈3,33 px — `check` 30,5 со штрихом 2,62. Цвет — `success`. В PLAN нет.
   */
  successCheck: { names: ['check'], size: 30.5, strokeWidth: 2.62, color: 'success' },
} as const satisfies Record<string, IconSpec>;

export type IconPlace = keyof typeof icons;
