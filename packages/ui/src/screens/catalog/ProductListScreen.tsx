// Список товаров (PLAN §2.2, §5.1, §12.5): подкатегория или «Все товары» [9300] и «Акции» [9318],
// шторка сортировки поверх [9320]; этап 3.3. Состав: ScreenHeader A (назад, заголовок, кнопка
// сортировки справа) → ProductGrid (поля 10). «Акции» — тот же экран (§12.5: «Как список 9300»),
// отличаются карточки: скидка, старая цена, точки xs. Шаблон презентационный: карточки, тексты
// (TEXTS.md «Акции и сортировка», «Назад») и колбэки — пропсами. SortSheet открывает приложение
// (`?sheet=sort`, §5.1). BottomNav — в корневом лэйауте.
import { ArrowUpDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { IconButton } from '../../controls/IconButton.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { ProductResults } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface ProductListScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Заголовок (h1): подкатегория «Блузки и рубашки» [9300], «Акции» [9318]. */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /**
   * Кнопка сортировки справа в шапке [9300, 9318] — открывает SortSheet [9320]. Подпись для
   * скринридера обязательна: текста у кнопки нет.
   */
  sort: Omit<ComponentProps<'button'>, 'children'> & { 'aria-label': string };
  /** Карточки `ProductCard` (при загрузке — `ProductCardSkeleton`). */
  children?: ReactNode;
  /** Под сеткой: подгрузка следующей страницы (keyset по 30, §6.2). */
  footer?: ReactNode;
  /**
   * Текст вместо сетки: товаров нет или список не загрузился. Скриншотов нет — заглушки
   * приложения (TEXTS.md) на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
  /** `aria-busy` сетки, пока грузится первая страница. */
  busy?: boolean;
}

export function ProductListScreen({
  title,
  backLabel,
  onBack,
  sort,
  children,
  footer,
  stateText,
  busy,
  ...props
}: ProductListScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Шапка 15,33–59,33: круг 44 в 10, сортировка 44 в 12 от правого края (334–378), §12.5
          «Список» [9300, 9318]. */}
      <ScreenHeader
        title={title}
        backLabel={backLabel}
        onBack={onBack}
        action={<IconButton icon={ArrowUpDown} {...sort} />}
        className="mt-[15.33px]"
      />
      {/* Сетка с 80,67 — 21,33 под шапкой; поля 10 — у ProductGrid [9300, 9318]. Текст
          состояния — с 236: 176,67 под шапкой. */}
      <ProductResults
        gutter={10}
        footer={footer}
        stateText={stateText}
        busy={busy}
        className="mt-[21.33px]"
        stateClassName="mt-[176.67px]"
      >
        {children}
      </ProductResults>
    </TabScreen>
  );
}
