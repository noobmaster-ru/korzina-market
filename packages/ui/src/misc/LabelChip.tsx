// LabelChip (PLAN §12.7): метка секции. default — «ОПИСАНИЕ», «ПОСТАВЩИК» в SectionCard
// товара [9302]; accent — «Категории» в FilterCard [9314]. Ширина — по тексту.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export type LabelChipVariant = 'default' | 'accent';

export interface LabelChipProps extends Omit<ComponentProps<'span'>, 'children'> {
  variant?: LabelChipVariant;
  /** Текст метки: «Описание», «Поставщик», «Категории» (TEXTS.md; регистр задаёт вариант). */
  children: ReactNode;
}

const VARIANTS = {
  // h 30 (§12.5 «чип h 30»; замер 9302: 266,33–296,33), поля 16,33 / 15,67: «ОПИСАНИЕ» — чип
  // 31–139,67, глифы 48–123; «ПОСТАВЩИК» — 31–150,67, глифы 48,33–134,67. Cap-линия на 0,33
  // выше центра — `pb` 0,67. Фон `gradient-label-chip` — по замеру 9302 (#FAFBFD → #F0F3FA,
  // JSDoc токена; ревью 2.2: прежний стоп #FDFEFD был светлее на 3–4 уровня). Текст:
  // - `type-label-caps` — 12/800 UPPER с трекингом 0,15 (размер и трекинг — замер, в §12.3
  //   13/800 +0.05em — JSDoc токена); вес 900 — только на стенде (компенсация рендера);
  // - цвет `label-chip-fg` #8A8D98 — альтернатива `text-subtle` из скобок §12.1, а не основной
  //   #8A949B: замер точный на обеих метках, [уточнить].
  default:
    'h-30 pr-[15.67px] pb-[0.67px] pl-[16.33px] bg-label-chip text-label-chip-fg type-label-caps',
  // h 26 (замер 9314: 87,67–113,67), поля 11 / 11,2: чип 25–116,67, глифы 37–104,33. Фон почти
  // белый (#FEFEFE…#FDFEFF на карточке #FBFCFE, снизу строка #FFFFFF) — `surface`.
  // Текст `accent` `type-filter-chip-label` — по замеру 12/900 (в §12.3 14/900 — JSDoc токена);
  // ширина «Категории» 67,33 против 66,33 у 12/900 — трекинг 0,12 только на стенде (компенсация
  // рендера, см. typography.ts). Cap-линия на 0,33 выше центра — `pb` 0,67.
  accent: 'h-26 pr-[11.2px] pb-[0.67px] pl-11 bg-surface text-accent type-filter-chip-label',
} as const satisfies Record<LabelChipVariant, string>;

export function LabelChip({ variant = 'default', className, children, ...props }: LabelChipProps) {
  return (
    <span
      data-variant={variant}
      className={cx(
        'inline-flex shrink-0 items-center rounded-pill whitespace-nowrap',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
