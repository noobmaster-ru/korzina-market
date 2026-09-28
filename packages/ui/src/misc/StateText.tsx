// StateTitle и StateDesc (PLAN §12.3, §12.7): заголовок-состояние и абзац в SubscriptionCard
// «Настроек» без доступа [9327] — «Нет активного доступа» и «Текущий доступ к каталогу
// неактивен…». Тексты — пропсами (TEXTS.md). Отступы задаёт родитель: блоки обрезаны до cap
// и базовой линии (`trim-cap`), поэтому отступ снаружи — это расстояние до cap / от базовой линии.
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

export interface StateTitleProps extends ComponentProps<'h2'> {}

/**
 * `state-title` 22/800 / 23px, `text-strong` (§12.3). Замер 9327: «Нет активного» — cap «Н»
 * 125,33, базовая линия 141 (cap-height 15,67 — это 22, а не 21); «доступа» — базовая линия
 * 164 (шаг 23). Переносится по ширине (на 9327 — из-за чипа справа).
 */
export function StateTitle({ className, ...props }: StateTitleProps) {
  return (
    <h2
      className={cx(
        // Трекинг −0,2 — в токене `state-title` (замер «эталон уже»: «Нет активного» 36,33–190,33
        // (154), у 22/800 без трекинга — 156,33, с −0,2 — 154). [уточнить] §12.3.
        'text-text-strong type-state-title trim-cap',
        className,
      )}
      {...props}
    />
  );
}

export interface StateDescProps extends ComponentProps<'p'> {}

/**
 * `state-desc` 14/700 / 18px, `text-state-desc` (§12.3). Замер 9327: cap первой строки
 * 210,67, базовые линии 220 / 238 / 256.
 */
export function StateDesc({ className, ...props }: StateDescProps) {
  return (
    <p
      className={cx(
        // `type-state-desc` — по границам слов 13,5/700/18px (в §12.3 14/700): «Текущий доступ
        // к каталогу неактивен. Это не» 35,67–353,67, у 13,5/700 — 35,67–354,67 (все 7 слов
        // в пределах 0,7 px). Как и прочие тексты «Настроек» (≈0,96 от §12.3) — JSDoc токена,
        // [уточнить] §12.3.
        'type-state-desc text-text-state-desc trim-cap',
        className,
      )}
      {...props}
    />
  );
}
