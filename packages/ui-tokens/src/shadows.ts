// Тени, свечения, фаска и размытия (PLAN §12.2, §12.1). В CSS: `--shadow-<имя>` → утилита
// `shadow-<имя>`, фаска — `--inset-shadow-bevel` (слот inset-shadow, компонуется с shadow-*),
// размытия — `--blur-<имя>` → `backdrop-blur-<имя>`.

import type { ColorToken } from './colors.ts';

export const shadows = {
  card: '0 15px 30px rgba(20, 40, 80, 0.08)',
  input: '0 15px 30px -6px rgba(20, 40, 80, 0.09)',
  control: '0 10px 16px rgba(20, 40, 80, 0.07)',
  nav: '0 20px 50px rgba(20, 40, 80, 0.08)',
  /** Обрезается `overflow:hidden` колонки. */
  photo: '0 18px 36px rgba(20, 40, 80, 0.1)',
  /** Активный таб; ≈ у «Фильтров» (`gradient-button-primary`). */
  'glow-tab': '0 15px 27px rgba(10, 128, 251, 0.27)',
  /** Активный круг нав-бара: «подъём» даёт только оно, сам круг центрирован по высоте. */
  'glow-nav': '0 11px 22px rgba(10, 128, 251, 0.3)',
  'glow-badge': '0 2px 6px rgba(10, 128, 251, 0.35)',
  /** Кнопка «Оформить подписку» — из строки `gradient-cta` §12.1. */
  'glow-cta': '0 8px 20px rgba(23, 128, 250, 0.3)',
  /**
   * «Розовое свечение вниз» активной кнопки-сердца (`favorite-btn-active`, 9322). В PLAN без
   * значения [уточнить]: оценка по столбцу под кнопкой на 9322 — розовый ≈10% у кольца,
   * ≈5% через 15px, сходит на нет к ≈30px.
   */
  'glow-favorite': '0 10px 24px rgba(254, 79, 120, 0.2)',
} as const satisfies Record<string, string>;

export type ShadowToken = keyof typeof shadows;

/**
 * Фаска (§12.2 `bevel`): `border: 1px solid #fff; box-shadow: inset 0 -1px 0 var(--bevel-line),
 * <тень>`. Поиск, кнопки-кружки, табы, нав-бар, карточки товара. Утилита `bevel` = рамка +
 * inset-линия; внешняя тень добавляется отдельно: `bevel shadow-card`.
 */
export const bevel = {
  border: { width: 1, color: 'white' },
  /** Линия inset снизу: `inset 0 -1px 0 <bevel-line>`. */
  insetLine: { offsetY: -1, color: 'bevel-line' },
} as const satisfies {
  border: { width: number; color: ColorToken };
  insetLine: { offsetY: number; color: ColorToken };
};

/** Размытия, px. */
export const blurs = {
  /** Подложка шторки `backdrop` + `blur(8px)`; на LOW-устройствах без blur. */
  backdrop: 8,
  /**
   * Кнопка ♡ Ø30 в карусели «Горячих»: `fav-glass-bg` + blur. Радиус в PLAN не задан
   * [уточнить], по умолчанию как у подложки.
   */
  'fav-glass': 8,
} as const satisfies Record<string, number>;
