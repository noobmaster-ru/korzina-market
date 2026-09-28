// StatusChip (PLAN §12.6, §12.7): статус подписки в SubscriptionCard «Настроек» — success
// «Оплачен» [9305] и neutral «Неактивен» [9327]. Высота 29, ширина — по тексту (73 и 86,33).
// Чипы триала и «автопродление выключено» — [уточнить] (TEXTS.md), их тоже делает neutral.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export type StatusChipVariant = 'success' | 'neutral';

export interface StatusChipProps extends Omit<ComponentProps<'span'>, 'children'> {
  variant?: StatusChipVariant;
  /** Текст статуса: «Оплачен», «Неактивен» (TEXTS.md). */
  children: ReactNode;
}

const VARIANTS = {
  // `success-bg` / `-fg` (§12.1): фон — замер #DEF2ED точно.
  success: 'bg-success-bg text-success-fg',
  // `chip-inactive-bg` / `-fg` (§12.1): фон — замер #EDF0F4 точно.
  neutral: 'bg-chip-inactive-bg text-chip-inactive-fg',
} as const satisfies Record<StatusChipVariant, string>;

export function StatusChip({
  variant = 'success',
  className,
  children,
  ...props
}: StatusChipProps) {
  return (
    <span
      data-variant={variant}
      className={cx(
        // h 29, поля 10 (§12.6: 73×29): «Оплачен» — чип 282–355 × 103–132, глифы 292,33–344,33;
        // «Неактивен» — чип 268,67–355, глифы 279,33–344,33.
        'inline-flex h-29 shrink-0 items-center rounded-pill px-10 whitespace-nowrap',
        // [уточнить] Текст 11/800 для обоих статусов: cap 8 у обоих — `chip-sm` (`status` по замеру
        // тоже 11/800, JSDoc токена). Ширина глифов 52 и 65 (у 11/800 в Chrome — 50,4 и 63) —
        // трекинг 0,25 только на стенде (компенсация рендера, как у Chip).
        'type-chip-sm',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
