// PriceCard (PLAN §12.1 `price-card-bg`, §12.5 «Товар», §12.7): карточка цены под галереей товара
// — 354×60, цена `price-lg` [9301 низ, 9302]. Лежит слоем ниже галереи: тень галереи падает на
// её верх (§12.1), поэтому галерея — `z-gallery`, а у карточки своего z-index нет.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { OldPrice } from '../misc/OldPrice.tsx';

export interface PriceCardProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Отформатированная цена: «1 700 ₽» (валюту и формат задаёт приложение). */
  children: ReactNode;
  /**
   * Старая цена — зачёркнута справа от цены, на той же базовой линии: показываем везде, где есть
   * `old_price` (§19 п. 32). [ждём скрин] Товара со старой ценой на скриншотах нет: вид — как
   * в карточке «Акций» [9318] (OldPrice), зазор 10.
   */
  oldPrice?: ReactNode;
}

export function PriceCard({ className, children, oldPrice, ...props }: PriceCardProps) {
  return (
    <div
      className={cx(
        // 354×60 на 18–372 × 177,67–237,67 (9302, §12.5), скругление `r-22` (§12.4). Тень —
        // `shadow-product-card`, как у карточек страницы товара (а не `shadow-card`; зазор до
        // «Описания» на 9302 — 222, в кадре 220). Заливка `bg-price-card` — не ровная
        // `price-card-bg` (§12.1 ≈#F7F8F9), а сверху вниз #F9FAFB → #F2F4F5 (JSDoc градиента:
        // с ровным токеном верхний край под тенью галереи теряется), [уточнить].
        // Фаска снизу темнее, чем `bevel`: линия `price-card-bevel-line` (9302: 235,67–236,67
        // #E5E9EE на #F1F3F5), рамка `section-border` — белый α ≈0,3 (под линией строка #F4F5F7),
        // [уточнить]. С `bevel-line` #EEF1F6 перепад ниже порога границ.
        'flex h-60 w-354 shrink-0 items-start rounded-22 shadow-product-card',
        // Градиент от внешнего края рамки: иначе под полупрозрачной рамкой сверху повторяется его низ.
        'bg-price-card bg-origin-border',
        'border border-section-border inset-shadow-price-card-bevel',
        // Cap цены на 18,33 ниже верха (196 при 177,67), глифы с 37,67 («1» — с боковым
        // отступом глифа ≈1,5): с рамкой 1 px поля 18 и 17,67 (trim-cap в Chrome — cap на 0,33
        // выше края бокса).
        'pt-18 pl-[17.67px]',
        className,
      )}
      {...props}
    >
      {/* У эталона строка шире на 2 % при той же высоте цифр (37,67–146 против 38–144,33 в Chrome) —
          трекинг 0,25 только на стенде (компенсация рендера, src/styles.css). */}
      <p className="whitespace-nowrap trim-cap type-price-lg text-text-primary">
        {children}
        {oldPrice !== undefined && oldPrice !== null && (
          <OldPrice className="ml-10">{oldPrice}</OldPrice>
        )}
      </p>
    </div>
  );
}
