// Radio (PLAN §12.1, §12.6, §12.7): кружок радио в строке шторки сортировки [9320]. Только
// визуальная часть: роль `radio`, `aria-checked`, клавиатуру и подпись даёт строка RadioRow
// (вся строка — цель нажатия, §12.7 SortSheet + RadioRow). Поэтому кружок — `span` с
// `aria-hidden`, а не `<input type="radio">`: у нативного input своя фокусная рамка и своя
// подпись, и строка с `role="radio"` дублировала бы его для скринридера.
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

export interface RadioProps extends Omit<ComponentProps<'span'>, 'children'> {
  /** Пункт выбран; дублируется в `data-state="on|off"`. */
  checked: boolean;
}

export function Radio({ checked, className, ...props }: RadioProps) {
  return (
    <span
      aria-hidden
      data-state={checked ? 'on' : 'off'}
      className={cx(
        // Ø22 (§12.6): замер 9320 — 349–371 по x (19 от правого края, §12.5), по y 499–521,
        // 557–579 (выключены) и 615–637 (включён). Центр — прозрачный: «цвет фона» из §12.1 —
        // это фон шторки под кружком (замер: центр #E9EBEF, строка вокруг #E9EBEF).
        'box-border inline-block size-22 shrink-0 rounded-round',
        // off — кольцо 2 `radio-off` (замер 349–351 и 369–371, #AAB2BB точно);
        // on — кольцо 7 `radio-on` (замер 349–356 и 364–371, #1684FF точно), центр Ø8 (в §12.1
        // «≈7,5»: 22 − 2 · 7 = 8, по замеру 356–364).
        'border-2 border-radio-off data-[state=on]:border-7 data-[state=on]:border-radio-on',
        className,
      )}
      {...props}
    />
  );
}
