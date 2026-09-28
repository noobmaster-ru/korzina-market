// OldPrice (PLAN §12.1, §12.3, §12.7): зачёркнутая старая цена в строке цены карточки товара
// «Акций» [9318] — справа от цены, на той же базовой линии. Отступ от цены (≈8) и выравнивание
// по базовой линии задаёт ProductCard, здесь — только сам текст. Корень — `<s>`: «цена больше
// не действует» — ровно семантика элемента. Строку цены форматирует приложение.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface OldPriceProps extends Omit<ComponentProps<'s'>, 'children'> {
  /** Отформатированная цена: «1 500 ₽». */
  children: ReactNode;
}

export function OldPrice({ className, children, ...props }: OldPriceProps) {
  return (
    <s
      className={cx(
        // Цвет — замер 9318 на фоне #E4E8EF: глиф #7F8790, линия #878F98, их пересечение #666F79
        // (линия рисуется отдельно и поверх глифа темнее). Обе — одна основа rgb(84,93,103):
        // глиф `price-old` α .70, линия `price-old-strike` α .64 (JSDoc токенов; в §12.1
        // `price-old` ≈rgba(82,96,111,.7) — глиф синее на 5 уровней, [уточнить]).
        'inline-block shrink-0 whitespace-nowrap text-price-old decoration-price-old-strike',
        // `type-price-old` — по замеру 18/600 (в §12.3 ≈17/800): высота цифр 12,67–13
        // (314,67–327,67), штрих цифр 2,33; зачёркивание 2 px (§12.1 «≈2px»; замер 321–323 при
        // базовой линии 327,5 — там же рисует Chrome) — в стиле. [уточнить]
        'type-price-old',
        className,
      )}
      {...props}
    >
      {children}
    </s>
  );
}
