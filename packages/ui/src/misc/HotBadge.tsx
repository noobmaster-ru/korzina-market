// HotBadge (PLAN §12.6, §12.7): оранжевая пилюля «Hot» с иконкой `flame` поверх фото товара.
// md — в сетке товаров (9300, 9318, 9321), sm — в карусели «Горячих предложений» (9326).
// Позицию на фото (отступ ≈8 в сетке, ≈6 в карусели) задаёт карточка, здесь — только пилюля.
// Замеры — measure по refs 9300, 9318, 9321, 9326 (координаты — в историях).
import { iconStroke, icons } from '@tema/ui-tokens';
import { Flame } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/** md — сетка товаров, sm — карусель «Горячих предложений» [9326]. */
export type HotBadgeSize = 'md' | 'sm';

export interface HotBadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  size?: HotBadgeSize;
  /** Текст бейджа: «Hot» (TEXTS.md). */
  children: ReactNode;
}

const SIZES = {
  // 62,67×25,33 (`sizes.hotBadge`; в §12.6 — «≈61×25», [уточнить]): 9300 — 18,33–81 ×
  // 396–421,33, 9318 — те же 62,67 по x, по y 25,33–25,67 (89–114,67; 397–422,33), 9321 —
  // 208,33–271 × 160,67–186,33.
  // Ширина — по содержимому: рамка 1 + поля + пламя + зазор + текст.
  // Пламя `icons.hotMd` 14 (в §12.6 — 12): охват глифа 9,33×12,33 (31–40,33 × 402–414,33) —
  // ровно Lucide `flame` 14 со штрихом 2. Текст `type-hot` 13,5/900 (в §12.3 13/900): «Hot» —
  // глифы 46,33–70 (23,67), cap 9,33 (403,33–412,67). Замеры — JSDoc токенов, [уточнить].
  md: {
    box: 'h-[25.33px] pr-[9.33px] pl-[9.33px] gap-[2.67px]',
    icon: icons.hotMd.size,
    // Центр cap на 0,67 выше центра пилюли (408 при 408,67) — `pb` 1,67 у строки lh 1.
    text: 'pb-[1.67px] type-hot',
  },
  // 50,67×21 (§12.5 «≈50×20»; 9326: 48,67–99,33 и 184,33–235 × 452,33–473,33). Пламя 12 —
  // как в §12.6 (охват 8×10,33: 58,67–66,67 × 457–467,33). Текст `type-hot-sm` 11/900 — в §12.3
  // стиля нет [уточнить]: «Hot» — глифы 71–90,67, cap 7,67 (458–465,67). Центр cap на 1
  // выше центра пилюли (461,83 при 462,83) — `pb` 2,67 у строки lh 1 (`type-hot-sm`).
  sm: {
    box: 'h-21 pr-[7.33px] pl-7 gap-[1.33px]',
    icon: icons.hot.size,
    text: 'pb-[2.67px] type-hot-sm',
  },
} as const satisfies Record<HotBadgeSize, { box: string; icon: number; text: string }>;

export function HotBadge({ size = 'md', className, children, ...props }: HotBadgeProps) {
  const variant = SIZES[size];
  return (
    <span
      data-size={size}
      className={cx(
        // `recipe-hot`: градиент с пятном, ободок 1px #FDD096, строки 1px под ободком, текст
        // белый с тенью 1px (замер 9300/9318 — в JSDoc `gradients.hot`).
        'inline-flex shrink-0 items-center rounded-pill whitespace-nowrap recipe-hot',
        variant.box,
        className,
      )}
      {...props}
    >
      {/*
       * Центр глифа пламени на ≈0,8 выше центра пилюли в обоих размерах (9300: 408,17 при
       * 408,67 + 0,29 смещения глифа в боксе Lucide) — `mb` 1,67 поднимает бокс на 0,83.
       */}
      <Flame
        aria-hidden
        size={variant.icon}
        strokeWidth={iconStroke.width}
        className="mb-[1.67px] shrink-0"
      />
      <span className={variant.text}>{children}</span>
    </span>
  );
}
