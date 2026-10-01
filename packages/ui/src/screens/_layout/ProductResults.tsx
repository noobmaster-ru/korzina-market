// Сетка товаров на экране (этап 3): выдача поиска на месте [9319; каталог и категория — §19
// п. 38], список подкатегории [9300] и «Акции» [9318]. Карточки, подгрузку и тексты передаёт
// приложение; шаблон ставит сетку или текст состояния на своё место.
import type { ReactNode } from 'react';
import { ProductGrid, type ProductGridGutter } from '../../cards/ProductGrid.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';

/**
 * Поиск на месте (§5.1, §19 п. 38: только товары, от 2 символов): выдача вместо контента экрана,
 * `?q=` в адресе. Выдача — карточки без заголовка (§6.2 `/v1/search`) [9319].
 */
export interface SearchContent {
  mode: 'search';
  /** Дополнительный режим этапа 7 (§6.5), сетка и состояния остаются у приложения. */
  content?: ReactNode;
  /** Карточки `ProductCard` (при загрузке — `ProductCardSkeleton`). */
  results: ReactNode;
  /** Под сеткой: подгрузка следующей страницы (датчик прокрутки, скелетоны). */
  footer?: ReactNode;
  /**
   * Текст вместо сетки: пустая выдача или ошибка загрузки. Скриншотов нет — наши заглушки
   * до текстов заказчика (TEXTS.md), место — как у пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
  /** `aria-busy` сетки, пока грузится первая страница. */
  busy?: boolean;
}

export interface ProductResultsProps extends Omit<SearchContent, 'mode' | 'results'> {
  /** Карточки сетки. */
  children: ReactNode;
  /** 12 — выдача поиска [9319]; 10 — списки [9300, 9318]. */
  gutter: ProductGridGutter;
  /** Отступ сетки от блока над ней. */
  className?: string;
  /**
   * Отступ текста состояния от блока над ним: бокс строки — с 236 (cap ≈240), как у пустого
   * «Избранного» [9295], §12.5.
   */
  stateClassName: string;
}

/** Задан ли текст состояния: `null`, `undefined` и `false` — нет (как у детей React). */
export function hasStateText(stateText: ReactNode): boolean {
  return stateText !== undefined && stateText !== null && stateText !== false;
}

/** Сетка `ProductGrid` и подвал — или строка `EmptyState`, если задан `stateText`. */
export function ProductResults({
  children,
  content,
  footer,
  stateText,
  busy,
  gutter,
  className,
  stateClassName,
}: ProductResultsProps) {
  if (content !== undefined) return <>{content}</>;
  if (hasStateText(stateText)) {
    return <EmptyState className={cx('px-10', stateClassName)}>{stateText}</EmptyState>;
  }
  return (
    <>
      <ProductGrid gutter={gutter} aria-busy={busy || undefined} className={className}>
        {children}
      </ProductGrid>
      {footer}
    </>
  );
}
