// TextField (PLAN §8.3 п.1, §12.7 PaywallSheet): поле ввода email для чека в шторке оплаты —
// «форма email и согласий (SearchField-стиль)». Своего скриншота нет (решение 11): бокс, рамка,
// фаска, тень, радиус и стиль текста — как у SearchField default [9297, 9299, 9295], только без
// лупы. Ошибка (неверный email) — минимальное решение на токенах, [уточнить] вид.
// Тексты (подпись, плейсхолдер, ошибка) — пропсами: их нет у конкурента, нужны от заказчика
// (TEXTS.md «Тексты, которых нет у конкурента»).
import { type ComponentProps, type ReactNode, useId } from 'react';
import { cx } from '../lib/cx.ts';

export type TextFieldType = 'email' | 'text';

export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'type' | 'size'> {
  /** email — поле для чека (§8.3); text — на будущее, тот же вид. */
  type?: TextFieldType;
  /**
   * Доступное имя поля (`aria-label`). [уточнить] Видимой подписи над полем нет: у SearchField её
   * тоже нет, имя видно в плейсхолдере. Если заказчик захочет подпись — это новый вид.
   */
  label: string;
  /**
   * Текст ошибки под полем. Задан — поле `aria-invalid`, текст связан через `aria-describedby`
   * и читается скринридером (`role="alert"` не ставим: объявление при отправке формы —
   * забота формы, текст ошибки [уточнить]).
   */
  error?: ReactNode;
}

export function TextField({
  type = 'email',
  label,
  error,
  className,
  id,
  'aria-describedby': describedBy,
  ...props
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const invalid = error !== undefined && error !== null && error !== false;
  return (
    // `className` — на корень (ширина, внешние отступы), остальные пропсы и `ref` — на input.
    <div className={cx('flex min-w-0 flex-col', className)}>
      <label
        data-invalid={invalid || undefined}
        className={cx(
          // Бокс SearchField default: высота 52,33 вместе с рамкой, фаска `bevel` (белая рамка +
          // линия `bevel-line` снизу), тень `shadow-input`, радиус `r-20` (замеры — SearchField).
          'relative flex h-[52.33px] min-w-0 cursor-text rounded-20 bevel bg-surface shadow-input',
          // [уточнить] Ошибка: рамка 1 px `favorite` вместо белой. Токена ошибки в §12.1 нет —
          // берём единственный красный цвет интерфейса (активное сердце), запрос токена — в отчёте.
          'data-invalid:border-favorite',
        )}
      >
        <input
          id={inputId}
          type={type}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={cx(describedBy, invalid && errorId) || undefined}
          autoComplete={type === 'email' ? 'email' : undefined}
          inputMode={type === 'email' ? 'email' : undefined}
          autoCapitalize={type === 'email' ? 'none' : undefined}
          spellCheck={type === 'email' ? false : undefined}
          className={cx(
            // Текст — как у SearchField: `type-input` 18/500, введённый `text-primary`,
            // плейсхолдер `text-placeholder`, подъём базовой линии `pb-[2.67px]` (замер 9297).
            // [уточнить] Поле слева 16 внутри рамки (лупы нет; отступ — §12.4 «поля карточек 16»).
            'h-full w-full min-w-0 appearance-none truncate rounded-[inherit] bg-transparent',
            'pr-16 pb-[2.67px] pl-16 type-input text-text-primary outline-none',
            'placeholder:text-text-placeholder',
            // [уточнить] disabled на скриншотах нет (§12.7) — как у SearchField: `icon-muted`.
            'disabled:cursor-default disabled:text-icon-muted disabled:placeholder:text-icon-muted',
          )}
          {...props}
        />
      </label>
      {invalid && (
        // [уточнить] Текст ошибки: `type-note` 13,4/700 (как у NoteCard), цвет `favorite`, отступ
        // 8 сверху и 16 слева — по полю текста в боксе.
        <p id={errorId} className="mt-8 pl-16 type-note text-favorite">
          {error}
        </p>
      )}
    </div>
  );
}
