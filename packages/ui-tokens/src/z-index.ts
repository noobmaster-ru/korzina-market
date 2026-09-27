// Шкала z-index (PLAN §5.1). В CSS — `--z-<слой>` и утилиты `z-<слой>`.

export const zIndex = {
  /** Оверлеи на фото: сердце, Hot, точки. */
  overlay: 1,
  /** Галерея над PriceCard: тень галереи ложится на карточку цены (§12.1 `price-card-bg`). */
  gallery: 1,
  /** Закреплённая полоса поиска главной (`position: sticky; top: 0`) [9325]. */
  sticky: 30,
  /** BottomNav. */
  nav: 40,
  /** Подложка шторки — перекрывает BottomNav [9303, 9320]. */
  backdrop: 50,
  sheet: 60,
  toast: 70,
} as const satisfies Record<string, number>;

export type ZLayer = keyof typeof zIndex;
