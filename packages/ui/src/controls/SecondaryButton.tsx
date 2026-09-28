// SecondaryButton (PLAN §12.1, §12.6, §12.7): нейтральная кнопка-пилюля — «Отменить подписку»
// в SubscriptionCard «Настроек» [9305]. Ширина — по содержимому.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface SecondaryButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Текст кнопки (TEXTS.md): «Отменить подписку». */
  children: ReactNode;
}

export function SecondaryButton({
  children,
  type = 'button',
  className,
  ...props
}: SecondaryButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        // Замер 9305: заливка 111,67–278,33 × 397–441 — 166,67×44 (§12.6: 167×44), рамки и тени
        // нет. Цвета `btn-neutral-bg` / `-fg` (замер #E4EBF3 / #778391, ±1 уровень).
        // Текст `type-btn-sm` 12,55/800 (в §12.3 13/800 — JSDoc токена, [уточнить]): глиф
        // 129,33–260,33 (131), cap 415–426. Поля 16,67 / 17,33 (глиф
        // с 129,33 при боковом поле «О» ≈0,7); текст на 0,67 ниже центра заливки — pt 1,33.
        'inline-flex h-44 shrink-0 items-center justify-center whitespace-nowrap rounded-pill pt-[1.33px] pr-[17.33px] pl-[16.67px]',
        'bg-btn-neutral-bg text-btn-neutral-fg type-btn-sm pressable',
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
