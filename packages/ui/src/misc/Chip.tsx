// Chip (PLAN §12.6, §12.7): пилюля h 26 под именем в ProfileCard [9296] — платформа
// («Telegram» с иконкой `badge-check`) и @username. Длинный текст обрезается «…».
// Замеры 9296: «Telegram» 107–199,33 × 146,67–172,67, «@noobmaster_rus» 206,33–332,67.
import { iconStroke, icons } from '@tema/ui-tokens';
import { BadgeCheck, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

/** tg — платформа входа (Telegram), neutral — @username. */
export type ChipVariant = 'tg' | 'neutral';

export interface ChipProps extends Omit<ComponentProps<'span'>, 'children'> {
  variant?: ChipVariant;
  /** Текст чипа: «Telegram», «@username» (TEXTS.md). */
  children: ReactNode;
}

const VARIANTS = {
  // `chip-tg-bg` / `-fg` — замер #DCF0FB / #1687BD, точно по §12.1. Иконка `badge-check` 14
  // (§12.6): охват глифа 13,33 с полями 9 слева и зазором 5 до текста.
  tg: { box: 'bg-chip-tg-bg text-chip-tg-fg', icon: BadgeCheck },
  // `chip-bg` / `-fg` — замер #E8EEF4 / #707D8C, точно по §12.1.
  neutral: { box: 'bg-chip-bg text-chip-fg', icon: null },
} as const satisfies Record<ChipVariant, { box: string; icon: LucideIcon | null }>;

export function Chip({ variant = 'neutral', className, children, ...props }: ChipProps) {
  const { box, icon: Icon } = VARIANTS[variant];
  return (
    <span
      data-variant={variant}
      className={cx(
        // h 26 (§12.6, замер 146,67–172,67), поля 9: «@noobmaster_rus» — текст 215,67–322,5
        // в чипе 206,33–332,67. `min-w-0` — чтобы чип сжимался в строке и текст резался «…».
        'inline-flex h-26 max-w-full min-w-0 shrink items-center gap-5 rounded-pill px-9',
        box,
        className,
      )}
      {...props}
    >
      {Icon && (
        <Icon
          aria-hidden
          size={icons.chip.size}
          strokeWidth={iconStroke.width}
          className="shrink-0"
        />
      )}
      {/*
       * `micro` 11/800 (cap-height 7,8 — как у 11 px), трекинга в §12.3 нет. Эталон шире:
       * «@noobmaster_rus» — глифы 106,8 против 103,3 у 11/800 в Chrome (с трекингом 0,25 — 106,65),
       * «Telegram» — 54 против 52 — компенсация рендера, только на стенде (`--type-micro-tracking`
       * в src/styles.css). Так же у StatusChip.
       * Cap-линия на 0,57 выше центра чипа (159,1 при 159,67) — `pb` 1,2 у строки.
       */}
      <span className="min-w-0 truncate pb-[1.2px] type-micro">{children}</span>
    </span>
  );
}
