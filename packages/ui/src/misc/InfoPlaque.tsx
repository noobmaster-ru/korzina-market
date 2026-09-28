// InfoPlaque (PLAN §12.1, §12.5, §12.7): неактивная плашка внизу SubscriptionCard «Настроек»
// без доступа [9327] — «Автопродление выключено. Текущий доступ не изменится.» Текст — пропсом
// (TEXTS.md). Замер 9327: плашка 35–355 × 454–512 (320×58), текст в 2 строки по центру.
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

export interface InfoPlaqueProps extends ComponentProps<'p'> {}

export function InfoPlaque({ className, ...props }: InfoPlaqueProps) {
  return (
    <p
      className={cx(
        // Фон `gradient-info-plaque` (90deg #E8EEF6 → #E3EBF5; замер слева #E7EEF6, справа
        // #E3ECF5), r `plaque` 15 (§12.5). Ширина — по родителю (320 в карточке 358 с полями 19).
        // Текст: глиф «А» первой строки 469–478, базовая линия второй — 495, до низа 17 — поля
        // считаются до cap и от базовой линии (`trim-cap`): 14,67 и 17,33 (cap-height шрифта
        // в Chrome чуть ниже глифа на iOS). По бокам 16:
        // «Автопродление выключено. Текущий» (253) помещается, а со словом «доступ» (≈304) — нет.
        'w-full rounded-plaque bg-info-plaque px-16 pt-[14.67px] pb-[17.33px] text-center text-text-state-desc',
        // `type-plaque` — по ширине строк 13,05/700/17px (в §12.3 14/700): «Автопродление
        // выключено. Текущий» 68,33–321,33 и «доступ не изменится.» 121,67–267 (у 13,2/700 — на
        // 1,3 и 2,3 шире). Так же ≈0,96 от §12.3 и остальные тексты «Настроек» (9305/9327) —
        // JSDoc токена, [уточнить] §12.3.
        'type-plaque trim-cap',
        className,
      )}
      {...props}
    />
  );
}
