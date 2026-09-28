// DiscountBadge (PLAN §12.6, §12.7): бейдж скидки «-N%» поверх фото товара в «Акциях» [9318].
// Два цвета: lime (−33%) и red (−60, −80, −87%); цвет по умолчанию — по порогу
// `discountRedThreshold` (50%, [уточнить] в PLAN §12.1). Позицию на фото (слева 8, снизу 7,5)
// задаёт карточка, здесь — только пилюля. Замеры — measure по ref 9318 (координаты — в историях).
import { discountRedThreshold } from '@tema/ui-tokens';
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

/** lime — скидка ниже порога, red — от порога и выше. */
export type DiscountTone = 'lime' | 'red';

export interface DiscountBadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  /** Скидка в процентах, целое положительное число: 33 → «-33%». */
  percent: number;
  /** Цвет. По умолчанию — по порогу `discountRedThreshold`: ниже — lime, от порога — red. */
  tone?: DiscountTone;
}

/** Цвет по умолчанию: от порога `discountRedThreshold` (50%) — red, ниже — lime. */
export function discountTone(percent: number): DiscountTone {
  return percent >= discountRedThreshold ? 'red' : 'lime';
}

/**
 * Текст бейджа. [уточнить] Знак — дефис-минус U+002D, как на скриншоте: у «-33%» охват знака
 * 3,33×2,33 (29,67–33 × 278,33–280,67), это дефис; минус U+2212 того же кегля шире вдвое
 * (≈7 px). В TEXTS.md записано «−{N}%» с U+2212 — расходится со скрином.
 */
export function discountLabel(percent: number): string {
  return `-${percent}%`;
}

const TONES = {
  // `recipe-discount-lime`: градиент с пятном, рамка #DFFC92, строки 1px под рамкой, текст
  // `discount-lime-fg` #1F2B37 (замер точный).
  lime: 'recipe-discount-lime',
  // `recipe-discount-red`: рамка #FAB5B4, текст белый с тенью 1px.
  red: 'recipe-discount-red',
} as const satisfies Record<DiscountTone, string>;

export function DiscountBadge({ percent, tone, className, ...props }: DiscountBadgeProps) {
  const resolved = tone ?? discountTone(percent);
  return (
    <span
      data-tone={resolved}
      className={cx(
        // h 25 (§12.6 «≈60×25»; замер 9318: 266,67–291,67, во втором ряду 24,67), ширина — по
        // тексту: «-33%» — 60,33 (18,33–78,67), «-60%» — 60,67, «-87%» — 59,33, «-80%» — 60,67.
        // Поля 9 / 9,33 внутри рамки 1: глифы «-33%» — 29,67–67,67.
        'inline-flex h-25 shrink-0 items-center rounded-pill pr-[9.33px] pl-9 whitespace-nowrap',
        // Текст `type-discount` 13,5/900 (в §12.3 13/900 — JSDoc токена, [уточнить]), как у
        // HotBadge: высота цифр 9,33 (274–283,33), ширина «-33%» 38. Центр цифр на 0,5 выше
        // центра пилюли (278,67 при 279,17) — `pb` 1.
        'pb-px type-discount',
        TONES[resolved],
        className,
      )}
      {...props}
    >
      {discountLabel(percent)}
    </span>
  );
}
