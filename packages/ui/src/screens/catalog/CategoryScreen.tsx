// «Категория» [9299; прокручено — 9298] (PLAN §2.2, §5.1, §12.5): этап 2, шаг 3.
// Состав: SearchField → ScreenHeader A (назад + название категории) → SubcategoryList
// («Все товары» + подкатегории). Шаблон презентационный: строки, тексты (TEXTS.md «Категория»,
// «Поиск», «Назад») и колбэки — пропсами; роутера, запросов и стора нет (этап 3.3).
// Поиск и шапка прокручиваются вместе с контентом (§5.1; 9298 — поле уехало за верх кадра).
import type { ComponentProps, ReactNode } from 'react';
import { SubcategoryList } from '../../cards/SubcategoryList.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface CategoryScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Поле поиска по категории: плейсхолдер «Поиск». */
  search: SearchFieldProps;
  /** Название категории (h1): «Женщинам», «Мужчинам». */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /** Строки: SubcategoryRow `variant="all"` («Все товары»), затем подкатегории. */
  rows: ReactNode;
  /** `aria-busy` списка на время загрузки (строки — SubcategoryRowSkeleton). */
  busy?: boolean;
}

export function CategoryScreen({
  search,
  title,
  backLabel,
  onBack,
  rows,
  busy,
  ...props
}: CategoryScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Поле 10–380 × 10–62,33 (§12.5, замер 9299). */}
      <SearchField {...search} className="mx-10 mt-10" />
      {/* Шапка 76,33–120,33: 14 под полем; поля 10 / 12 — у самой строки A. */}
      <ScreenHeader title={title} backLabel={backLabel} onBack={onBack} className="mt-14" />
      {/* Карточка 14–376 с 137: 16,67 под шапкой (замер 9299, §12.5 «Категория»). */}
      <SubcategoryList aria-busy={busy || undefined} className="mx-14 mt-[16.67px]">
        {rows}
      </SubcategoryList>
    </TabScreen>
  );
}
