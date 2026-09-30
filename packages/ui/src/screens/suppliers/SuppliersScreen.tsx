// «Поставщики» [9314; прокручено — 9316; шторка «Категории» поверх — 9315; с фильтром — 9446,
// шторка с выбором — 9445] (PLAN §2.2, §5.1, §12.5 «Поставщики»): этапы 3.5, 6.3. Состав:
// ScreenHeader A (назад, заголовок, справа пусто) → FilterCard («Категории» и кнопка «Фильтры»)
// → SupplierList. Шаблон презентационный: строки, тексты (TEXTS.md «Поставщики», «Назад»)
// и колбэки — пропсами. Список 400–500 строк виртуализирует приложение (§5.1, TanStack
// Virtual): оно же отдаёт сюда видимые строки и распорки, а по `listRef` меряет, где список
// начинается. Шторку категорий (CategoryPickerSheet) открывает приложение (`?sheet=filter`,
// §5.1). BottomNav — в корневом лэйауте.
import type { ComponentProps, ReactNode, Ref } from 'react';
import { FilterCard, type FilterCardProps } from '../../cards/FilterCard.tsx';
import { SubscribeCard, type SubscribeCardProps } from '../../cards/SubscribeCard.tsx';
import { SupplierList } from '../../cards/SupplierList.tsx';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { hasStateText } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface SuppliersScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Заголовок (h1): «Поставщики» [9314]. */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /**
   * Карточка фильтра: «Категории» / «Все категории» / «Показаны все поставщики каталога»
   * и «Фильтры» [9314]; с выбором — «3 выбрано», чипы категорий и «Сбросить» [9446].
   */
  filter: FilterCardProps;
  /** Строки SupplierRow (при загрузке — SupplierRowSkeleton) и распорки виртуализации. */
  children?: ReactNode;
  /** Список (`ul`): от его верха приложение считает отступ строк для виртуализации. */
  listRef?: Ref<HTMLUListElement>;
  /** Под списком: подгрузка следующей страницы (keyset по 30, §6.2). */
  footer?: ReactNode;
  /**
   * Текст вместо списка: поставщиков нет, нет доступа или список не загрузился. Скриншотов нет —
   * заглушки приложения (TEXTS.md) на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
  /** `aria-busy` списка, пока грузится первая страница. */
  busy?: boolean;
  /**
   * Нет доступа (решение 5): вместо карточки фильтра и списка — SubscribeCard [9326] с кнопкой
   * «Оформить подписку» (шторка оплаты). Скриншота нет [уточнить], тексты — заглушки (TEXTS.md).
   */
  locked?: Omit<SubscribeCardProps, 'className'> | undefined;
}

export function SuppliersScreen({
  title,
  backLabel,
  onBack,
  filter,
  children,
  listRef,
  footer,
  stateText,
  busy,
  locked,
  ...props
}: SuppliersScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Шапка 15,33–59,33: круг 44 в 10, действия справа нет (§12.5 «Поставщики» [9314]). */}
      <ScreenHeader title={title} backLabel={backLabel} onBack={onBack} className="mt-[15.33px]" />
      <div className="flex flex-col px-10">
        {locked ? (
          // На месте карточки фильтра: 10–380 с 72,67 [уточнить].
          <SubscribeCard {...locked} className="mt-[13.33px]" />
        ) : (
          // FilterCard 10–380 × 72,67–188,67 — 13,33 под шапкой (§12.5).
          <FilterCard {...filter} className="mt-[13.33px]" />
        )}
        {locked ? null : hasStateText(stateText) ? (
          // С 236 (cap ≈240), как у пустого «Избранного» [9295]: 47,33 под карточкой фильтра.
          <EmptyState className="mt-[47.33px]">{stateText}</EmptyState>
        ) : (
          <>
            {/* Список 10–380 с 200,67 — 12 под карточкой фильтра (§12.5). */}
            <SupplierList ref={listRef} aria-busy={busy || undefined} className="mt-12">
              {children}
            </SupplierList>
            {footer}
          </>
        )}
      </div>
    </TabScreen>
  );
}
