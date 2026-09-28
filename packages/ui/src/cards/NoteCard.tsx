// NoteCard (PLAN §12.1, §12.5, §12.7): заметка под SubscriptionCard «Настроек» [9305, 9327] —
// щит с галочкой и «Отмена отключает будущие автоматические списания…». Текст — пропсом
// (TEXTS.md). Замер 9305: карточка 18–372 × 474–551, на 9327 — 545–622 (через 14 после
// SubscriptionCard, в §12.5 — 14,3).
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { type LucideIcon, ShieldCheck } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface NoteCardProps extends Omit<ComponentProps<'aside'>, 'children'> {
  /** Текст заметки (TEXTS.md). */
  children: ReactNode;
  /** Иконка слева; по умолчанию `shield-check` (§12.6). */
  icon?: LucideIcon;
}

/** Иконка по умолчанию — `shield-check` (`icons.noteCard`). */
const NOTE_ICON: IconSpec = icons.noteCard;

export function NoteCard({
  children,
  icon: Icon = ShieldCheck,
  className,
  ...props
}: NoteCardProps) {
  return (
    <aside
      className={cx(
        // Замер 9305: рамка 1 px `note-border` (замер #E8EBF0, токен #E7EAEF) на 18–19 и 371–372
        // по x, 474–475 и 550–551 по y — 354×77 (в §12.5 — 18,3–371,7: 353,4). Заливка `note-bg`
        // (180deg #F2F4F7 → #F7F9FB; замер #F1F4F7 → #F8F9FB), r `note-card` 17 (§12.4). Тени нет:
        // фон вокруг — чистый `gradient-page`.
        'flex min-w-0 items-start rounded-note-card border border-note-border bg-note pt-[11.67px] pr-16 pb-16 pl-14',
        className,
      )}
      {...props}
    >
      {/*
       * `shield-check` `accent`: охват глифа 35,33–49,67 × 487,67–505,33 (14,33 × 17,67) — это
       * `icons.noteCard` 19,33, а не 20 из §12.6 (у 20 — 15 × 18,3): как и прочее в «Настройках»,
       * ≈0,96 [уточнить] §12.6. Верх бокса иконки — на уровне верха первой строки текста.
       */}
      <Icon
        aria-hidden
        size={NOTE_ICON.size}
        strokeWidth={NOTE_ICON.strokeWidth ?? iconStroke.width}
        className="shrink-0 text-accent"
      />
      {/*
       * Текст с x 62 (§12.5: 63 — это глиф «О»): `type-note` 13,4/700/17 `note-fg` (в §12.3 13/700 —
       * по границам слов 13,4, JSDoc токена) [уточнить]. Cap первой строки 490,67, базовые линии
       * 500 / 517 / 534, до низа карточки 17.
       */}
      <p className="ml-[9.67px] min-w-0 flex-1 pt-[3.9px] type-note text-note-fg trim-cap">
        {children}
      </p>
    </aside>
  );
}
