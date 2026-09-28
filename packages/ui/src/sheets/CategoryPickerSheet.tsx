// CategoryPickerSheet (PLAN §12.5, §12.7): шторка «Категории» с мультивыбором [9315] — фильтр
// списка поставщиков (кнопка «Фильтры» в FilterCard). Сетка чипов ChipButton в 2 колонки,
// каждый чип — переключатель (aria-pressed); изменение — `onChange(selectedIds)`.
// [ждём скрин] Кнопок «Применить» / «Сбросить» и вида выбранного чипа на скриншотах нет —
// кнопок не делаем, выбранный чип — минимальное решение ChipButton.
import type { ReactNode } from 'react';
import { ChipButton } from '../controls/ChipButton.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface CategoryOption {
  id: string;
  /** Название категории (контент каталога): «Новый Год», «Одежда для детей». */
  label: ReactNode;
}

export interface CategoryPickerSheetProps
  extends Omit<BottomSheetProps, 'children' | 'subtitleVariant' | 'onChange'> {
  categories: readonly CategoryOption[];
  selectedIds: readonly string[];
  onChange: (selectedIds: string[]) => void;
}

export function CategoryPickerSheet({
  categories,
  selectedIds,
  onChange,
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
    <BottomSheet {...props} subtitleVariant="hint">
      {/* Сетка [9315]: 2 колонки по 171,5 (19–190,67 и 199,67–371), зазоры 9, поля 19 (§12.5);
          ряды 58, с двумя строками — 60 (ряд растягивает оба чипа). Шторка упирается в предел
          высоты, сетка прокручивается вместе со шторкой; низ — 16 после последнего ряда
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
