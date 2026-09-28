// ImportantPill (PLAN §12.5, §12.7): плашка «ВАЖНО!» в правом верхнем углу InfoCard главной
// [9294] — тёмная пилюля с жёлтым текстом. Замер: 286,33–364,33 × 164,33–187,33.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface ImportantPillProps extends Omit<ComponentProps<'span'>, 'children'> {
  /** Текст плашки: «ВАЖНО!» (TEXTS.md). */
  children: ReactNode;
}

export function ImportantPill({ className, children, ...props }: ImportantPillProps) {
  return (
    <span
      className={cx(
        // [уточнить] 78×23, в §12.5 — 77×23: ширина — поля 12 + текст (глифы 299–351,33).
        // `important-bg` / `-fg` — замер #202A36 / #FEF06B точно.
        'inline-flex h-23 shrink-0 items-center rounded-pill px-12 whitespace-nowrap',
        'bg-important-bg text-important-fg',
        // `type-caption-caps` — по замеру 12/800 UPPER без трекинга (в §12.3 12/900 +0.04em —
        // JSDoc токена, [уточнить]): ширина глифов 52,33, cap «В» 8,33. При 900 без трекинга
        // ширина тоже 52,33 (ревью 2.2) — вес определён слабее, чем размер. Cap-линия на 0,33
        // ниже центра пилюли (176,17 при 175,83) — `pt` 0,67.
        'pt-[0.67px] type-caption-caps',
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
