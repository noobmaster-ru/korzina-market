// CategoryPickerSheet (PLAN §12.5, §12.7): шторка «Категории» с мультивыбором [9315; с выбором —
// 9445] — фильтр списка поставщиков (кнопка «Фильтры» в FilterCard). Сетка чипов ChipButton в
// 2 колонки, каждый чип — переключатель (aria-pressed); изменение — `onChange(selectedIds)`,
// список фильтруется сразу, как у конкурента (решение заказчика 30.09.2026: кнопки «Применить»
// нет). Пока выбрано хоть что-то, справа от заголовка — «Сбросить» [9445], подзаголовок —
// «N выбрано» (задаёт приложение); без выбора — «Можно выбрать несколько» [9315].
import type { ReactNode } from 'react';
import { ChipButton } from '../controls/ChipButton.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface CategoryOption {
  id: string;
  /** Название категории (контент каталога): «Новый Год», «Одежда для детей». */
  label: ReactNode;
}

export interface CategoryPickerSheetProps
  extends Omit<
    BottomSheetProps,
    'children' | 'subtitleVariant' | 'onChange' | 'action' | 'titleVariant'
  > {
  categories: readonly CategoryOption[];
  selectedIds: readonly string[];
  /** Выбор изменился — список фильтруется сразу. */
  onChange: (selectedIds: string[]) => void;
  /** «Сбросить» в шапке [9445]: снять весь выбор. Кнопка есть, пока что-то выбрано. */
  resetLabel: ReactNode;
  onReset: () => void;
}

export function CategoryPickerSheet({
  categories,
  selectedIds,
  onChange,
  resetLabel,
  onReset,
  ...props
}: CategoryPickerSheetProps) {
  const selected = new Set(selectedIds);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // Порядок — как в каталоге, а не порядок нажатий.
    onChange(categories.filter((category) => next.has(category.id)).map((c) => c.id));
  }

  return (
    <BottomSheet
      {...props}
      subtitleVariant="hint"
      action={
        selected.size === 0 ? undefined : (
          // «Сбросить» [9445]: 276,67–371 × 205,33–241,33 — пилюля 94,33×36 с каймой 1
          // `reset-pill-border` (#C9E0FA), заливка `reset-pill-bg` (#E6EFF9). Текст `accent`:
          // глифы 290–357,33 (поля 12 внутри каймы), cap 218, базовая линия 227,67, x-высота 7 —
          // `type-row-value` 13,4/900: по ширине, как «Включено» в «Настройках» [9305].
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-36 items-center rounded-pill border border-reset-pill-border bg-reset-pill-bg px-12 text-accent type-row-value pressable"
          >
            {resetLabel}
          </button>
        )
      }
    >
      {/* Сетка [9315]: 2 колонки по 171,5 (19–190,67 и 199,67–371), зазоры 9, поля 19 (§12.5);
          ряды 58, с двумя строками — 60 (ряд растягивает оба чипа). Шторка упирается в предел
          высоты, сетка прокручивается вместе с шапкой; низ — 16 после последнего ряда
          [уточнить]: конец списка на скриншоте закрыт нав-баром.
          role="list": у `ul` без маркеров (preflight Tailwind) WebKit снимает роль списка для
          VoiceOver — в Telegram на iOS это WKWebView. */}
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit без role не объявляет список без маркеров */}
      <ul role="list" className="grid grid-cols-2 gap-9 pb-16">
        {categories.map((category) => (
          // Ячейка — flex: чип тянется на высоту ряда (60, если сосед в две строки).
          <li key={category.id} className="flex">
            <ChipButton pressed={selected.has(category.id)} onClick={() => toggle(category.id)}>
              {category.label}
            </ChipButton>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
