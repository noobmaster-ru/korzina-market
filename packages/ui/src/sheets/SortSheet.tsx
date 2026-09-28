// SortSheet + RadioRow (PLAN §6.2, §12.5, §12.7): шторка «Какие товары показать сначала» [9320]
// в списке товаров и «Акциях». Пункты — «Дешевле / Дороже / Новинки», значения — параметр `sort`
// API каталога (`price_asc | price_desc | new`, §6.2). Выбор — `onValueChange`; закрыть шторку
// после выбора решает экран (`open` / `onOpenChange`) — [уточнить] по видео-референсу.
import { type ComponentProps, type ReactNode, useId } from 'react';
import { Radio } from '../controls/Radio.tsx';
import { cx } from '../lib/cx.ts';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

/** Порядок товаров — `sort` в API каталога (§6.2). */
export type SortValue = 'price_asc' | 'price_desc' | 'new';

export interface RadioRowProps
  extends Omit<ComponentProps<'input'>, 'type' | 'children' | 'className' | 'onChange'> {
  /** Подпись пункта (TEXTS.md): «Дешевле», «Дороже», «Новинки». */
  label: ReactNode;
  checked: boolean;
  onSelect: () => void;
  /** Классы строки (label) — для внешних отступов. */
  className?: string;
}

/**
 * Строка радио-группы [9320]: вся строка — `label` с нативным `input type="radio"` (он скрыт,
 * виден кружок Radio справа): стрелки, Tab и скринридер работают как у обычной радио-группы.
 * Высота 57 + разделитель 1 `divider-sheet` снизу — и после последней строки (§12.5).
 */
export function RadioRow({ label, checked, onSelect, className, ref, ...props }: RadioRowProps) {
  return (
    <label
      className={cx(
        // Строки 481,33–538,33, 539,33–596,33, 597,33–654,33 (57), разделители 538,33 / 596,33 /
        // 654,33 толщиной 1, #E3E5EA — `divider-sheet` точно; разделитель и строка — 19–371.
        'flex h-58 w-full cursor-pointer items-center justify-between border-b border-divider-sheet',
        // Подпись, `text-primary` (§12.3): «Дешевле» — глифы 19–101 (82), «Дороже» — 19–90,67,
        // «Новинки» — 20–98; cap ≈12 по центру строки (504–516,33 при строке 481,33–538,33).
        // `type-radio-label` 17/900 (§12.3); кегль 17,33 только на стенде (компенсация рендера, src/styles.css).
        'type-radio-label text-text-primary',
        // [уточнить] Нажатие на скриншоте не видно: строка во всю ширину, поэтому без scale —
        // только затемнение, как у `pressable`. Фокус с клавиатуры — рамка `accent` по строке.
        'active:brightness-96 transition-[filter] duration-press ease-standard',
        'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-accent',
        className,
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      <input
        ref={ref}
        type="radio"
        checked={checked}
        onChange={onSelect}
        className="sr-only"
        {...props}
      />
      {/* Кружок Ø22 у правого края строки: 349–371, в 19 от края шторки (§12.5). */}
      <Radio checked={checked} className="ml-12" />
    </label>
  );
}

export interface SortOption {
  value: SortValue;
  label: ReactNode;
}

export interface SortSheetProps extends Omit<BottomSheetProps, 'children' | 'subtitle'> {
  /** Пункты в порядке показа: Дешевле, Дороже, Новинки (TEXTS.md). */
  options: readonly SortOption[];
  value: SortValue;
  onValueChange: (value: SortValue) => void;
}

export function SortSheet({ options, value, onValueChange, title, ...props }: SortSheetProps) {
  const labelId = useId();
  const name = useId();
  return (
    <BottomSheet {...props} title={<span id={labelId}>{title}</span>}>
      {/* Низ: от последнего разделителя (низ 655,33) до края вьюпорта — 63,33 [9320]. У шторки
          контактов — 86,67, поэтому отступ задаёт содержимое — [уточнить]. */}
      {/* Группа нативных радио с ролью radiogroup: скринридер называет её группой выбора. */}
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="flex min-w-0 flex-col pb-[63.33px]"
      >
        {options.map((option) => (
          <RadioRow
            key={option.value}
            name={name}
            value={option.value}
            label={option.label}
            checked={option.value === value}
            onSelect={() => onValueChange(option.value)}
          />
        ))}
      </div>
    </BottomSheet>
  );
}
