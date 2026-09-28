// ProductGrid (PLAN §12.5 «Список», «Акции», «Поиск», §12.7): сетка карточек товаров в 2 колонки.
// Поля 10 — список, «Акции», избранное, страница поставщика (9300, 9318, 9321, 9317); поля 12 —
// результаты поиска на главной (9319). Верх сетки задаёт экран (9300 — 80,67; 9319 — 166).
import { Children, type ComponentProps, type ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/** 10 — сетки товаров; 12 — поиск на главной [9319]. */
export type ProductGridGutter = 10 | 12;

export interface ProductGridProps extends Omit<ComponentProps<'ul'>, 'children'> {
  /** Карточки: ProductCard или ProductCardSkeleton. Каждая оборачивается в `<li>`. */
  children: ReactNode;
  gutter?: ProductGridGutter;
}

const GUTTERS = {
  // Колонки 10–190 и 200–380 (замер `row` по рамке фото на 9300, 9318, 9321, 9317): поля 10,
  // зазор 10, карточка 180.
  10: 'px-10',
  // [9319] Колонки 12–190 и 200–378: поля 12 (§12.5), зазор тот же 10, карточка 178.
  12: 'px-12',
} as const satisfies Record<ProductGridGutter, string>;

export function ProductGrid({ children, gutter = 10, className, ...props }: ProductGridProps) {
  return (
    <ul
      data-gutter={gutter}
      className={cx(
        // Шаг ряда 306,67 (9300: верх фото 80,67 → 387,33; §12.5 «306,7»): карточка 290,17
        // (фото 219,5 + строка цены + 2 строки названия) и зазор 16,5. Со старой ценой строка цены
        // выше на 1 — шаг 307,67, как на 9318 (388,33).
        'grid grid-cols-2 gap-x-10 gap-y-[16.5px]',
        GUTTERS[gutter],
        className,
      )}
      {...props}
    >
      {Children.map(children, (child) =>
        child === null || child === undefined || child === false ? null : (
          <li className="flex min-w-0 flex-col">{child}</li>
        ),
      )}
    </ul>
  );
}
