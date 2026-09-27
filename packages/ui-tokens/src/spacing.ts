// Отступы (PLAN §12.4). В Tailwind `--spacing: 1px`, поэтому число в утилите — это CSS px
// из замера: `px-16`, `gap-8`, `w-358`, `h-60`; дробные — произвольным значением `h-[51.33px]`.

/** Единица шкалы Tailwind: все размеры задаются в CSS px из замеров. */
export const spacingUnit = '1px';

/** Шкала с шагом 2 (§12.4). Значения вне её — константы компонентов (§12.0). */
export const spacingScale = [4, 6, 8, 10, 12, 14, 16, 18, 20, 24] as const;

/**
 * Поля страницы — как у конкурента [скрин], нормализация [уточнить] (§12.4). px от края
 * вьюпорта 390.
 */
export const pageGutters = {
  /** Главная. */
  home: 10,
  /** Сетка товаров. */
  productGrid: 10,
  /** Избранное: поиск, табы. */
  favorites: 10,
  /** Экран категории. */
  category: 10,
  /** Кнопка «назад» слева. */
  backButton: 10,
  /** Поиск каталога. */
  catalogSearch: 12,
  /** Правые кнопки ScreenHeader. */
  screenHeaderActions: 12,
  /** Сетка результатов поиска на главной [9319] (§12.5). */
  searchResults: 12,
  /** Карточка-список. */
  subcategoryList: 14,
  /** Галерея товара. */
  gallery: 14,
  /** Карточки профиля. */
  profileCards: 16,
  /** Карточки товара. */
  productCards: 16,
  /** Поиск в хедере. */
  heroSearch: 16,
  /** Сетка каталога. */
  catalogGrid: 18,
  /** PriceCard. */
  priceCard: 18,
} as const satisfies Record<string, number>;
