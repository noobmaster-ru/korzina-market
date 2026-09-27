// Размеры компонентов и иконки (PLAN §12.6). CSS px; `≈` из PLAN — в комментариях.
// В разметке — утилиты с `--spacing: 1px` (`size-44`, `h-[51.3px]`).

import type { ColorToken } from './colors.ts';

export const sizes = {
  iconButton: 44,
  /** IconButton 36 — второй размер из состава §12.7. */
  iconButtonSm: 36,
  /** IconButton 42 — ScreenHeader C («Настройки», FAQ); стрелка — `icons.iconButton42`. */
  iconButton42: 42,
  /** Сердце на фото: Ø35, отступ 9 сверху и 10 справа. */
  photoHeart: { size: 35, top: 9, right: 10 },
  searchField: { height: 51.3 },
  /** Hot ≈61×25, отступ 8. */
  hotBadge: { width: 61, height: 25, inset: 8 },
  /** Трек 132×44: `padding 4; gap 5; columns 60px 60px`, элемент 60×36. */
  segmentedControl: {
    track: { width: 132, height: 44 },
    padding: 4,
    gap: 5,
    columns: [60, 60],
    item: { width: 60, height: 36 },
  },
  /** ProfileCard h 94: аватар 60 (r 20), чипы h 26. */
  profileCard: { height: 94, avatar: 60, avatarRadius: 20, chipHeight: 26 },
  /** SettingsList: строки по 73, иконбокс 42. */
  settingsList: { rowHeight: 73, iconbox: 42 },
  /**
   * HeroFavButton — без подложки: Lucide `heart` 22, `strokeWidth` 3,5, белый.
   * Счётчик Ø23: `hero-counter-bg` / `-fg`.
   */
  heroFavButton: { icon: 22, strokeWidth: 3.5, counter: 23 },
  /** FavoriteButton в списке поставщиков: Ø42, иконка 22; активное — `recipe-favorite-btn-active`. */
  favoriteButton: { size: 42, icon: 22 },
  /** Радио сортировки Ø22: выкл. — кольцо 2px, вкл. — кольцо ≈7px и центр Ø≈7,5 цвета фона. */
  radio: { size: 22, offRing: 2, onRing: 7, onCenter: 7.5 },
  /** DiscountBadge ≈60×25, как Hot. */
  discountBadge: { width: 60, height: 25 },
  statusChip: { width: 73, height: 29 },
  secondaryButton: { width: 167, height: 44 },
  backPill: { width: 105, height: 38 },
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
  /** Подложка-пилюля; null — по PLAN её нет. */
  readonly pill: { readonly width: number; readonly height: number } | null;
  readonly position: {
    readonly right?: number;
    readonly bottom: number;
    readonly centered?: true;
  };
}

/**
 * PhotoDots (§12.6). Рамка пилюли 1–1,5px (`dots-pill-border`) — `pillBorder` [уточнить].
 */
export const photoDots = {
  /**
   * Сетка товаров. [уточнить] По PLAN пилюли нет, но на 9300/9318 точки сетки тоже лежат
   * в пилюле с такой же светлой рамкой (≈81×21).
   */
  sm: {
    dot: 6,
    active: { width: 13, height: 5.3 },
    gap: 6.7,
    pill: null,
    position: { right: 8, bottom: 7.7 },
  },
  /** Галерея товара; зазор ≈14. */
  lg: {
    dot: 7,
    active: { width: 17, height: 8 },
    gap: 14,
    pill: { width: 126, height: 29 },
    position: { bottom: 11, centered: true },
  },
  pillBorder: 1.5,
} as const satisfies {
  sm: PhotoDotsVariant;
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
  photoHeart: { names: ['heart'], size: 21 },
  iconbox: { names: ['settings', 'circle-help', 'coins'], size: 22 },
  /** «Все товары» в боксе 64. */
  allProducts: { names: ['package'], size: 32 },
  chevron: { names: ['chevron-right'], size: 20 },
  contactRow: { names: ['message-circle'], size: 28 },
  supplierAction: { names: ['message-circle', 'store'], size: 26 },
  chip: { names: ['badge-check'], size: 14 },
  hot: { names: ['flame'], size: 12 },
  settingsRow: {
    names: ['calendar-days', 'clock', 'refresh-cw'],
    size: 18,
    note: 'на 9327 ≈16',
  },
  /** Пилюля «Горячих предложений»: пламя белое. */
  hotOffersFlame: { names: ['flame'], size: 18, color: 'white' },
  hotOffersChevron: { names: ['chevron-right'], size: 24 },
  noteCard: { names: ['shield-check'], size: 20 },
  accordion: { names: ['chevron-down', 'chevron-up'], size: 20 },
  filters: { names: ['sliders-horizontal'], size: 18 },
  /** Плейсхолдер аватара поставщика; цвет — `text-primary`. */
  supplierAvatarPlaceholder: { names: ['store'], size: 24, color: 'text-primary' },
  /** Кнопка «Избранное» на странице поставщика. */
  supplierFavorite: { names: ['heart'], size: 26 },
  /** HeroFavButton (§12.6): белое сердце без подложки. */
  heroFav: { names: ['heart'], size: 22, strokeWidth: 3.5, color: 'white' },
  /** FavoriteButton в списке поставщиков (§12.6). */
  favoriteButton: { names: ['heart'], size: 22 },
  /**
   * IconButton 42 в ScreenHeader C (§12.6): стрелка «≈20», `#233044` (токен `icon-button-42`).
   * Замер 9305/9306: охват стрелки ≈14,1 CSS px и штрих ≈1,73 — это size 21 при stroke 2
   * (14,0 и 1,75); у size 20 — 13,3 и 1,67. [уточнить] внести в PLAN §12.6.
   */
  iconButton42: { names: ['arrow-left'], size: 21, color: 'icon-button-42' },
} as const satisfies Record<string, IconSpec>;

export type IconPlace = keyof typeof icons;
