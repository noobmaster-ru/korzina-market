// «Категория» [9299; прокручено — 9298] (PLAN §2.2, §5.1, §12.5): этап 2, шаг 3; поиск на месте —
// этап 3.3. Состав: SearchField → ScreenHeader A (назад + название категории) → SubcategoryList
// («Все товары» + подкатегории) или выдача поиска. Шаблон презентационный: строки, тексты
// (TEXTS.md «Категория», «Поиск», «Назад») и колбэки — пропсами; роутера, запросов и стора нет.
// Поиск и шапка прокручиваются вместе с контентом (§5.1; 9298 — поле уехало за верх кадра).
import type { ComponentProps, ReactNode } from 'react';
import { SubcategoryList } from '../../cards/SubcategoryList.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { hasStateText, ProductResults, type SearchContent } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Подкатегории [9299]. */
export interface CategoryListContent {
  mode: 'list';
  /** Строки: SubcategoryRow `variant="all"` («Все товары»), затем подкатегории. */
  rows: ReactNode;
  /** `aria-busy` списка на время загрузки (строки — SubcategoryRowSkeleton). */
  busy?: boolean;
  /**
   * Текст вместо списка: категория не загрузилась или её нет. Скриншота нет — заглушка
   * приложения (TEXTS.md) на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
}

export type CategoryContent = CategoryListContent | SearchContent;

export interface CategoryScreenProps
  extends Omit<TabScreenProps, 'children' | 'title' | 'content'> {
  /** Поле поиска: плейсхолдер «Поиск». */
  search: SearchFieldProps;
  /** Название категории (h1): «Женщинам», «Мужчинам». */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /**
   * Подкатегории или выдача поиска на месте (`?q=`, §19 п. 38: ищем по всему каталогу, только
   * товары). Выдачи в категории на скриншотах нет [ждём скрин]: шапка с «назад» остаётся, сетка
   * (поля 12, как у выдачи главной [9319]) — на месте списка, через 21,33 под шапкой, как у
   * списка товаров [9300].
   */
  content: CategoryContent;
}

/** Текст состояния — с 236 (cap ≈240, §12.5 «Избранное»): 115,67 под шапкой (низ 120,33). */
const STATE = 'mt-[115.67px]';

export function CategoryScreen({
  search,
  title,
  backLabel,
  onBack,
  content,
  ...props
}: CategoryScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Поле 10–380 × 10–62,33 (§12.5, замер 9299). */}
      <SearchField {...search} className="mx-10 mt-10" />
      {/* Шапка 76,33–120,33: 14 под полем; поля 10 / 12 — у самой строки A. */}
      <ScreenHeader title={title} backLabel={backLabel} onBack={onBack} className="mt-14" />
      {content.mode === 'search' ? (
        <ProductResults
          gutter={12}
          content={content.content}
          footer={content.footer}
          stateText={content.stateText}
          busy={content.busy}
          className="mt-[21.33px]"
          stateClassName={STATE}
        >
          {content.results}
        </ProductResults>
      ) : hasStateText(content.stateText) ? (
        <EmptyState className={cx('px-10', STATE)}>{content.stateText}</EmptyState>
      ) : (
        // Карточка 14–376 с 137: 16,67 под шапкой (замер 9299, §12.5 «Категория»).
        <SubcategoryList aria-busy={content.busy || undefined} className="mx-14 mt-[16.67px]">
          {content.rows}
        </SubcategoryList>
      )}
    </TabScreen>
  );
}
