// EmptyState (PLAN §12.3, §12.5, §12.7): строка «В избранном пока пусто» по центру экрана
// «Избранное» без товаров [9295]. Только текст — иконки и кнопки на скриншоте нет.
// Вертикальное место (cap ≈240, §12.5) задаёт экран. Замеры — measure по ref 9295.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface EmptyStateProps extends Omit<ComponentProps<'p'>, 'children'> {
  /** Текст (TEXTS.md «Избранное»): «В избранном пока пусто». */
  children: ReactNode;
}

export function EmptyState({ children, className, ...props }: EmptyStateProps) {
  return (
    <p
      className={cx(
        // `body` 16/1.19 (§12.3), по центру: глифы 100–290,33 (центр 195,17) × cap 240–251,33.
        // Цвет — замер #8A949B, `text-subtle` (§12.1). Вес — `body` 500 (§12.3); эталон плотнее:
        // глифы 190,33 (у 500 в Chrome — 187,7, у 590 — 191,0), как у абзаца InfoCard — 590
        // только на стенде (компенсация рендера, src/styles.css).
        'type-body text-center text-text-subtle',
        className,
      )}
      {...props}
    >
      {children}
    </p>
  );
}
