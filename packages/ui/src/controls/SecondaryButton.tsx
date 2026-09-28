// SecondaryButton (PLAN §12.1, §12.6, §12.7): нейтральная кнопка. Варианты: пилюля «Отменить
// подписку» в SubscriptionCard «Настроек» [9305] и «Сбросить» внизу шторки «Категории» —
// рядом с «Применить» (PrimaryButton sheet; скриншота нет, решение заказчика 28.09.2026).
// Ширина — по содержимому; растянуть — снаружи (`className="w-full"`).
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/** pill — «Отменить подписку» [9305]; sheet — «Сбросить» в шторке. */
export type SecondaryButtonVariant = 'pill' | 'sheet';

export interface SecondaryButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Текст кнопки (TEXTS.md): «Отменить подписку», «Сбросить». */
  children: ReactNode;
  variant?: SecondaryButtonVariant;
}

const VARIANTS = {
  // Замер 9305: заливка 111,67–278,33 × 397–441 — 166,67×44 (§12.6: 167×44), рамки и тени
  // нет. Текст `type-btn-sm` 12,55/800 (в §12.3 13/800 — JSDoc токена, [уточнить]): глиф
  // 129,33–260,33 (131), cap 415–426. Поля 16,67 / 17,33 (глиф с 129,33 при боковом поле «О»
  // ≈0,7); текст на 0,67 ниже центра заливки — pt 1,33.
  pill: 'h-44 rounded-pill pt-[1.33px] pr-[17.33px] pl-[16.67px] type-btn-sm',
  // «Сбросить» в шторке: скриншота нет [уточнить] — геометрия соседней «Применить»
  // (PrimaryButton sheet: h 48, r ≈17, `type-btn-primary`), цвета — «Отменить подписку».
  sheet: 'h-48 rounded-button-primary px-16 type-btn-primary',
} as const satisfies Record<SecondaryButtonVariant, string>;

export function SecondaryButton({
  children,
  variant = 'pill',
  type = 'button',
  className,
  ...props
}: SecondaryButtonProps) {
  return (
    <button
      type={type}
      data-variant={variant}
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap',
        VARIANTS[variant],
        // Цвета `btn-neutral-bg` / `-fg` (замер 9305 #E4EBF3 / #778391, ±1 уровень).
        'bg-btn-neutral-bg text-btn-neutral-fg pressable',
        // [уточнить] disabled на скриншотах нет (§12.7): текст `icon-muted`, нажатие отключено.
        'disabled:text-icon-muted',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
