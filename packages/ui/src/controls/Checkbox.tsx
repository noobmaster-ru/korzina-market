// Checkbox (PLAN §8.3 п.1, §12.7 PaywallSheet): чекбокс согласия в шторке оплаты — акцепт оферты
// и автоплатежа, согласие на обработку ПД (два отдельных, без предзаполненной галочки [закон]).
// Своего скриншота нет (решение 11): квадрат собран на токенах кружка Radio [9320] — Ø22,
// кольцо 2 `radio-off` в выключенном состоянии, заливка `radio-on` во включённом. Форма квадрата,
// радиус, галочка и стиль подписи — [уточнить].
// Нативный `<input type="checkbox">` скрыт (`sr-only`), но остаётся в форме и в дереве доступности:
// роль, `checked`, `required`, клавиатура (пробел) — от него. Подпись — содержимое `<label>`,
// ссылку на документ передаёт потребитель (тап по ссылке открывает её, а не ставит галочку).
import { Check } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type' | 'children'> {
  /** Подпись согласия (TEXTS.md, тексты нужны от заказчика) — может содержать ссылку. */
  children: ReactNode;
}

/**
 * [уточнить] Галочка: Lucide `check` 16 в квадрате 22, штрих 3 (толще `iconStroke` 2, чтобы белое на
 * `radio-on` читалось при 16 px). Токена иконки нет — запрос в отчёте шага.
 */
const CHECK_ICON = { size: 16, strokeWidth: 3 } as const;

export function Checkbox({ children, className, disabled, ...props }: CheckboxProps) {
  return (
    // `className` — на корень (внешние отступы), остальные пропсы и `ref` — на input.
    <label
      className={cx(
        'flex min-w-0 cursor-pointer items-start gap-12',
        disabled && 'cursor-default',
        className,
      )}
    >
      <input type="checkbox" disabled={disabled} className="peer sr-only" {...props} />
      <span
        aria-hidden
        className={cx(
          // Квадрат 22 — размер кружка Radio (§12.6). [уточнить] Радиус 6 — не из §12.4 (там от
          // 12): квадрат со скруглением, а не круг, чтобы чекбокс не читался как радио.
          'box-border inline-flex size-22 shrink-0 items-center justify-center rounded-[6px]',
          // off — рамка 2 `radio-off`, галочка прозрачная; on — заливка и рамка `radio-on`,
          // галочка белая (`on-accent`).
          'border-2 border-radio-off text-transparent',
          'peer-checked:border-radio-on peer-checked:bg-radio-on peer-checked:text-on-accent',
          // Фокус с клавиатуры — рамка `accent` 2 px, как у строки RadioRow, [уточнить].
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent',
          // Ошибка (форма пометила поле `aria-invalid`) — рамка `favorite`, как у TextField.
          'peer-aria-invalid:border-favorite',
          // [уточнить] disabled на скриншотах нет (§12.7): бледнее, как PrimaryButton.
          'peer-disabled:opacity-50',
        )}
      >
        <Check aria-hidden size={CHECK_ICON.size} strokeWidth={CHECK_ICON.strokeWidth} />
      </span>
      {/*
       * [уточнить] Подпись — `type-note` 13,4/700/17 `note-fg`, как текст NoteCard под формой.
       * Центр первой строки (17) — на центре квадрата 22: сдвиг 2,5.
       */}
      <span className="min-w-0 flex-1 pt-[2.5px] type-note text-note-fg peer-disabled:opacity-50">
        {children}
      </span>
    </label>
  );
}
