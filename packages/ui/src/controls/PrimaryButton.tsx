// PrimaryButton (PLAN §12.1, §12.3, §12.7): кнопка с белым текстом. Синие варианты: «Фильтры»
// в FilterCard [9314], «Оформить подписку» в SubscribeCard [9326] (тот же стиль — у кнопок
// способов оплаты в PaywallSheet, §12.7) и «Применить» в шторке «Категории» (скриншота нет,
// решение заказчика 28.09.2026); зелёный — шторки отмены подписки [9441, 9443]. Ширина — по
// содержимому; растянуть на ширину родителя можно снаружи (`className="w-full"`: своей ширины
// у кнопки нет).
import { iconStroke, icons } from '@tema/ui-tokens';
import { SlidersHorizontal } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/**
 * filter — «Фильтры» с иконкой [9314]; cta — «Оформить подписку» [9326]; sheet — «Применить»
 * внизу шторки (без иконки); success — зелёная «👉 ОСТАВИТЬ ДОСТУП» / «Готово» [9441, 9443].
 */
export type PrimaryButtonVariant = 'filter' | 'cta' | 'sheet' | 'success';

export interface PrimaryButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Текст кнопки (TEXTS.md): «Фильтры», «Оформить подписку». */
  children: ReactNode;
  variant?: PrimaryButtonVariant;
}

const VARIANTS = {
  // «Фильтры» [9314]: рамка 238,33–365 × 106,67–154,67 — 126,67×48 (в §12.4/§12.5 — 125×48,
  // ширина у нас по содержимому, [уточнить]). Рецепт `recipe-button-primary`: рамка 1px
  // #BBDAFE (замер #B9D8FD), строка белого α 0,38 под ней (#74B7FD). r ≈17 (§12.4) —
  // `rounded-button-primary`. Иконка `sliders-horizontal` 18 (§12.6): охват глифа
  // 254,67–269,33 × 123,67–138,33 — бокс 18 с x 253 (отступ внутри рамки 13,67). Текст
  // «Фильтры»: глиф 280–348,67 (68,67), cap 125,67–138 — `type-btn-primary` 14,4/900 (в §12.3
  // 15/900 — JSDoc токена, [уточнить]). Свечение рецепта — `glow-button-primary` (α 0,2 по
  // замеру: под кнопкой #CAE2FE, слева #E7F2FE; в §12.1 «≈ glow-tab», [уточнить]).
  filter: {
    box: 'h-48 gap-8 rounded-button-primary recipe-button-primary pr-[14.33px] pl-[13.67px] type-btn-primary',
    icon: true,
  },
  // «Оформить подписку» [9326]: рамка 25,67–229 × 309,67–356,67 — 203,33×47. В §12.5 записано
  // 203×44: высота по замеру 47 (рамка 1px сверху и снизу входит), [уточнить] PLAN §12.5.
  // Рецепт `recipe-cta`: рамка белая α 0,7 (#C0DEFE), строка белого α 0,35 (#76BAFE), свечение
  // `glow-cta` по замеру (0 12px 22px α .24; в §12.1 0 8px 20px α .3 — JSDoc токена).
  // Радиус `rounded-cta` 17,5 по профилю угла (заливка внутри рамки скруглена ≈16,5: у 16 угол
  // острее на 1–1,3 px), а не r16 из §12.5 — [уточнить] PLAN §12.5.
  // Текст `type-cta` 15,33/800 (в §12.3 16/800; вес 900 — только на стенде, компенсация рендера):
  // глиф 44,67–210,33 (165,67), штрих 2,67–3.
  // Поля 17 / 17,5: глиф с 44,67, правый край рамки — 229.
  cta: {
    box: 'h-47 rounded-cta recipe-cta pr-[17.5px] pl-[17px] type-cta',
    icon: false,
  },
  // «Применить» в шторке «Категории»: скриншота нет [уточнить] — геометрия и рецепт «Фильтров»
  // (h 48, r ≈17, `recipe-button-primary`, `type-btn-primary`) без иконки, поля 16.
  sheet: {
    box: 'h-48 rounded-button-primary recipe-button-primary px-16 type-btn-primary',
    icon: false,
  },
  // Зелёная [9441: 19–371 × 551,33–603,33; 9443: 603,33–655,33] — 52 в высоту, r ≈17 по профилю
  // угла (`rounded-button-primary`), заливка `success` ровная, без рамки. Текст белый
  // `type-btn-primary`: «ОСТАВИТЬ ДОСТУП» — cap 572,67–582,33 (у 14,4/900 — 10,2), «Готово» —
  // 624,67–634; по центру заливки. Свечение `glow-success` ложится и на кнопку под ней —
  // слой задаёт шторка (ConfirmSheet).
  success: {
    box: 'h-52 rounded-button-primary bg-success px-16 text-white shadow-glow-success type-btn-primary',
    icon: false,
  },
} as const satisfies Record<PrimaryButtonVariant, { box: string; icon: boolean }>;

export function PrimaryButton({
  children,
  variant = 'cta',
  type = 'button',
  className,
  ...props
}: PrimaryButtonProps) {
  const spec = VARIANTS[variant];
  return (
    <button
      type={type}
      data-variant={variant}
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap pressable',
        spec.box,
        // [уточнить] disabled на скриншотах нет (§12.7): кнопка бледнеет, нажатие не
        // срабатывает (pressable пропускает :disabled).
        'disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {spec.icon && (
        <SlidersHorizontal
          aria-hidden
          className="shrink-0"
          size={icons.filters.size}
          strokeWidth={iconStroke.width}
        />
      )}
      {children}
    </button>
  );
}
