// Badge / Counter (PLAN §12.6, §12.7): круглый счётчик с числом. Три места:
// - nav — бейдж на сердце нав-бара, Ø19 (9294 «0», 9321/9322 «4»). Позицию на иконке
//   (+12,5; −12,5 от центра круга) задаёт BottomNav, здесь — только сам кружок;
// - tab — счётчик в SegmentedTabs «Избранного» (9295, 9321, 9322): у активного и неактивного
//   таба разная заливка, цвет цифры и свечение;
// - hero — счётчик у белого сердца в синем хедере главной (9294, 9319, 9326).
// Замеры — measure по refs 9294, 9295, 9321, 9322 (координаты — в историях).
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

export type BadgeVariant = 'nav' | 'tab' | 'hero';

export interface BadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  variant: BadgeVariant;
  /**
   * Число в счётчике. [уточнить] Больше 99 на скриншотах нет — выводится как есть, пилюля
   * растёт по ширине (min-width держит круг для одной цифры).
   */
  count: number;
  /** Только для `tab`: счётчик активного таба (синий таб). */
  active?: boolean;
}

const VARIANTS = {
  // Ø19 (9294, 9321: x 244,33–263,33, y 643,67–662,67 — и с «0», и с «4»). `recipe-badge`:
  // градиент, кольцо inset 1px #C2DDFD (замер #C0DBFC…#C4E0FD) и строка белого α .43 под ним
  // (замер #86BFFD на 644,67–645,67); свечение — ниже. Цифра — `type-nav-badge` 11/900
  // белая: высота «0» 8,0, по центру круга (653,1 при центре 653,17). Поля 5,5: «0» (8,0) →
  // ровно 19; число из двух цифр растягивает пилюлю. Свечение `glow-badge` — по замеру 9294
  // (0 8,5px 16px α .3; в §12.2 — 0 2px 6px α .35, JSDoc токена).
  nav: 'h-19 min-w-19 px-[5.5px] recipe-badge type-nav-badge',
  // Ø24 по высоте (9295: y 91,33–115,33). Ширина зависит от цифры: «0» — 25 (122,67–147,67),
  // «2» — 24,33 (9321: 123–147,33): рамка 1px белая + поля 7,17 + ширина цифры, как у пилюли.
  // Цифра `counter-tab` 12/900 (замер; в §12.3 `counter` 13/900 — JSDoc токена). Центр цифры
  // на 0,2 выше центра пилюли (103,1 при 103,33) — `pb` 0,67.
  tab: 'h-24 px-[7.17px] pb-[0.67px] border border-white type-counter-tab',
  // Белая пилюля 23,33×19,33 в кольце 1,33 цвета `hero-counter-fg` (9294, `measure --tol 0`:
  // белое 350,33–373,67 × 24,67–44, кольцо #2A90FD 349–375 × 23,33–45,33). Кольцо — `ring`
  // (box-shadow) снаружи: рамку 1,33 Chrome округляет вниз до 3 device px. [уточнить] В §12.6
  // «Ø23» — это ширина, высота 19,33 (`sizes.heroFavButton.counter`). Цифра `hero-counter-fg`
  // `counter-hero` 14/900 (замер; в §12.3 `counter` 13/900). Поля 6,36 / 7,02: «0» (9,95) →
  // 23,33, глиф 357,67–366 — на 0,33 левее центра пилюли. Центр цифры на 0,33 выше центра
  // пилюли (34,5 при 34,67) — `pb` 0,67.
  hero: cx(
    'h-[19.33px] min-w-[23.33px] pr-[7.02px] pb-[0.67px] pl-[6.36px] ring-[1.33px] ring-hero-counter-fg',
    'bg-hero-counter-bg text-hero-counter-fg type-counter-hero',
  ),
} as const satisfies Record<BadgeVariant, string>;

const TAB_STATES = {
  // Активный таб (9295 «Товары»): `recipe-counter-tab-active` — заливка от #F8FBFE слева сверху
  // к #ECF5FE справа снизу, под белой рамкой ещё строка белого, цифра `accent` (замер точный)
  // с тенью 1px вниз. Замер вне §12.1 — JSDoc рецепта, [уточнить].
  active: 'recipe-counter-tab-active',
  // Неактивный таб (9295/9321 «Поставщики», 9322 «Товары»): `recipe-counter-tab-inactive` —
  // заливка почти белая, цифра `counter-tab-fg` #1F86FE (на 9 уровней светлее `accent` по R),
  // голубое свечение `glow-counter-tab`. Замер вне §12.1, [уточнить].
  inactive: 'recipe-counter-tab-inactive',
} as const;

export function Badge({ variant, count, active = false, className, ...props }: BadgeProps) {
  return (
    <span
      data-variant={variant}
      data-state={variant === 'tab' ? (active ? 'active' : 'inactive') : undefined}
      className={cx(
        // Цифры пропорциональные, как на скриншотах: «0» шире «2» (tab — 25 против 24,33).
        'inline-flex shrink-0 items-center justify-center rounded-pill',
        VARIANTS[variant],
        variant === 'tab' && TAB_STATES[active ? 'active' : 'inactive'],
        className,
      )}
      {...props}
    >
      {count}
    </span>
  );
}
