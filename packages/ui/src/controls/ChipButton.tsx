// ChipButton (PLAN §12.1, §12.3, §12.7): чип мультивыбора в шторке «Категории» [9315; выбранные
// — 9445] — переключатель с aria-pressed. Ширину задаёт сетка шторки (2 колонки по 171,5, зазор 9, §12.5):
// чип тянется на всю ячейку, высота — не меньше 58, с двумя строками текста — 60 (у всех чипов
// ряда одна высота: ячейки сетки растягиваются по ряду).
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface ChipButtonProps
  extends Omit<ComponentProps<'button'>, 'children' | 'aria-pressed'> {
  /** Название категории (контент каталога): «Новый Год», «Одежда для детей». */
  children: ReactNode;
  /** Категория выбрана; дублируется в aria-pressed. */
  pressed: boolean;
}

export function ChipButton({
  children,
  pressed,
  type = 'button',
  className,
  ...props
}: ChipButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={cx(
        // Замер 9315: чипы 19–190,67 и 199,67–371 (171,67 / 171,33 — это 171,5 из §12.5 на сетке
        // device px), ряды 319,67–377,67 (58), 386,67–446,67 (60: «Одежда для детей» в 2 строки),
        // 455,67–513,67, 522,67–580,67 — зазор 9. Поля по y 13 и кайма 1: две строки по 16 дают
        // 13 + 32 + 13 + 2 = 60 (ревью 2.2: с py-14 было 62, и ряды шторки ниже съезжали на 2),
        // одна строка — min-h 58 и центр по высоте (cap «Текстиль» 546–557 в чипе 522,67–580,67).
        'flex min-h-58 w-full items-center py-13 text-left pressable',
        // `recipe-choice-chip` — всё по замеру 9315 (JSDoc рецепта и `gradient-choice-chip`):
        // градиент 147deg #FCFDFE → #EEF4FB (в §12.1 90deg), кайма по сторонам «от света» (в §12.1
        // одна ≈#FDFEFE), блик 1px под каймой и тень `shadow-choice-chip` (в §12.1 их нет), текст
        // `choice-chip-fg`. r ≈19 (§12.4) — `rounded-choice-chip`. [уточнить] PLAN §12.1.
        'rounded-choice-chip recipe-choice-chip',
        // Текст `type-choice-chip` 15,33/900/16 (в §12.3 17/900 — JSDoc токена): левый край глифов
        // 35 / 215 при чипе 19 / 199,67 — поле 13,67 внутри каймы плюс боковое поле глифа (у «Н»
        // в Chrome ≈1,67); cap 11, шаг строк 16 (базовые линии 413,8 / 429,67).
        'px-[13.67px] type-choice-chip',
        // Выбранный [9445] — синий: `recipe-choice-chip-selected` (градиент 145deg, кайма
        // #D7EAFE, светлая строка под каймой, голубое свечение, текст белый).
        'aria-pressed:recipe-choice-chip-selected',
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
