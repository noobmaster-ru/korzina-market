// CategoryPickerSheet (PLAN §12.5, §12.7): шторка «Категории» с мультивыбором [9315] — фильтр
// списка поставщиков (кнопка «Фильтры» в FilterCard). Сетка чипов ChipButton в 2 колонки,
// каждый чип — переключатель (aria-pressed); изменение — `onChange(selectedIds)`. Внизу —
// «Сбросить» и «Применить» (решение заказчика 28.09.2026; на 9315 их нет, скриншота нет):
// чипы меняют только выбор в шторке, список фильтрует «Применить». Вид выбранного чипа —
// [ждём скрин], минимальное решение ChipButton.
import type { ReactNode } from 'react';
import { ChipButton } from '../controls/ChipButton.tsx';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { SecondaryButton } from '../controls/SecondaryButton.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface CategoryOption {
  id: string;
  /** Название категории (контент каталога): «Новый Год», «Одежда для детей». */
  label: ReactNode;
}

export interface CategoryPickerSheetProps
  extends Omit<BottomSheetProps, 'children' | 'subtitleVariant' | 'onChange' | 'footer'> {
  categories: readonly CategoryOption[];
  selectedIds: readonly string[];
  onChange: (selectedIds: string[]) => void;
  /** «Сбросить» (решение заказчика): снять выбор в шторке; список меняет «Применить». */
  resetLabel: ReactNode;
  onReset: () => void;
  /** Снимать нечего: ни один чип не выбран. */
  resetDisabled?: boolean;
  /** «Применить» (решение заказчика): отфильтровать список выбранным и закрыть шторку. */
  applyLabel: ReactNode;
  onApply: () => void;
}

export function CategoryPickerSheet({
  categories,
  selectedIds,
  onChange,
  resetLabel,
  onReset,
  resetDisabled,
  applyLabel,
  onApply,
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
      footer={
        // Скриншота нет [уточнить]: кнопки по колонкам сетки чипов (2 × 171,5, зазор 9, поля 19),
        // высота 48, как у «Фильтров»; разделитель сверху — `divider-sheet` (строки сортировки
        // 9320): чипы уходят под него при прокрутке. Снизу 16 — как у нав-бара (§12.5).
        <div className="grid shrink-0 grid-cols-2 gap-9 border-t border-divider-sheet px-18 pt-12 pb-16">
          <SecondaryButton
            variant="sheet"
            onClick={onReset}
            disabled={resetDisabled}
            className="w-full"
          >
            {resetLabel}
          </SecondaryButton>
          <PrimaryButton variant="sheet" onClick={onApply} className="w-full">
            {applyLabel}
          </PrimaryButton>
        </div>
      }
    >
      {/* Сетка [9315]: 2 колонки по 171,5 (19–190,67 и 199,67–371), зазоры 9, поля 19 (§12.5);
          ряды 58, с двумя строками — 60 (ряд растягивает оба чипа). Шторка упирается в предел
          высоты, сетка прокручивается вместе с шапкой над кнопками; низ — 16 после последнего
          ряда [уточнить]: конец списка на скриншоте закрыт нав-баром.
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
