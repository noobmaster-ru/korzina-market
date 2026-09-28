// BackPill (PLAN §12.6, §12.7): пилюля «← Назад» в шапке страницы поставщика
// (SupplierHeaderCard [9317]). Ширина — по содержимому.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { ArrowLeft } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/**
 * Стрелка `icons.backPill` — замер 9317: охват глифа 47–63 × 49–65 (16×16) и штрих 2 — это
 * `arrow-left` 24 со штрихом 2 (§12.6 для BackPill размера не задаёт).
 */
const ARROW: IconSpec = icons.backPill;

export interface BackPillProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Подпись (TEXTS.md): «Назад». */
  children: ReactNode;
}

export function BackPill({ children, type = 'button', className, ...props }: BackPillProps) {
  return (
    <button
      type={type}
      className={cx(
        // Замер 9317: рамка 32,67–138 × 38,33–76,33 — 105,33×38 (§12.6: 105×38). Фаска как
        // у IconButton 44: рамка 1px белая + линия `bevel-line` снизу (74,33–75,33 #F0F3F6),
        // заливка белая, тень под пилюлей (#F2F2F4 на карточке #FCFCFC) — `shadow-control`.
        // Бокс стрелки 43–67 — отступ слева 9,33 от рамки; зазор до текста 7,33, справа 12,33.
        'inline-flex h-38 shrink-0 items-center gap-[7.33px] whitespace-nowrap rounded-pill pr-[12.33px] pl-[9.33px]',
        'bevel bg-surface shadow-control text-text-muted-strong pressable',
        // Текст `type-back-pill` 15,33/900 (в §12.3 15/900 — JSDoc токена, [уточнить]): глиф
        // 75,67–124,67 (49), cap 52–62,67.
        'type-back-pill',
        // [уточнить] disabled на скриншотах нет (§12.7): текст и стрелка `icon-muted`.
        'disabled:text-icon-muted',
        className,
      )}
      {...props}
    >
      {/* Стрелка на эталоне на 0,33 выше центра пилюли: бокс 45–69 при центре 57,33. */}
      <ArrowLeft
        aria-hidden
        className="shrink-0 -translate-y-[0.33px]"
        size={ARROW.size}
        strokeWidth={ARROW.strokeWidth ?? iconStroke.width}
      />
      {children}
    </button>
  );
}
