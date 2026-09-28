// «Избранное» (PLAN §2.2, §5.1, §12.5; этап 3.6): один маршрут `/favorites` — табы «Товары N /
// Поставщики N», пусто [9295] или заполнено [9321 товары, 9322 поставщики]. Каркас и отступы верха —
// образец infra `screens/favorites-empty` (9295), здесь добавлены заполненные табы.
// Состав: SearchField + IconButton сортировки (только на «Товарах»: на 9322 её нет, поле во всю
// ширину) → SegmentedTabs → контент таба (ProductGrid / SupplierList) или EmptyState.
// Шаблон презентационный: данные, тексты (TEXTS.md «Избранное») и колбэки — пропсами; фильтрация
// поиском, сортировка и счётчики — у приложения. BottomNav — в корневом лэйауте.
import { ArrowUpDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { IconButton } from '../../controls/IconButton.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { type SegmentedTab, SegmentedTabs } from '../../controls/SegmentedTabs.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export type FavoritesTab = 'products' | 'suppliers';

export interface FavoritesScreenProps extends Omit<TabScreenProps, 'children'> {
  /** Поле поиска: плейсхолдер «Найти в избранном», значение и обработчики — от приложения. */
  search: SearchFieldProps;
  /**
   * Кнопка сортировки справа от поиска (9295, 9321) — открывает SortSheet. Показывается только
   * на «Товарах»: на «Поставщиках» (9322) её нет. [уточнить] Пустых «Поставщиков» на скриншотах
   * нет — считаем, что и там её нет.
   */
  sort: Omit<ComponentProps<'button'>, 'children'> & { 'aria-label': string };
  /** Табы «Товары» / «Поставщики» со счётчиками. */
  tabs: readonly [SegmentedTab<FavoritesTab>, SegmentedTab<FavoritesTab>];
  tab: FavoritesTab;
  onTabChange?: (tab: FavoritesTab) => void;
  /** Подпись табов для скринридера (на скриншоте её нет). */
  tabsLabel: string;
  /**
   * Контент активного таба: `ProductGrid` из ProductCard (товары) или `SupplierList` (поставщики).
   * Пусто (`null` / `undefined`) — пустое состояние `emptyText`.
   */
  children?: ReactNode;
  /** Текст пустого состояния: «В избранном пока пусто» (9295). */
  emptyText: ReactNode;
}

/**
 * Отступ контента под табами (низ табов 130,33):
 * - товары — сетка на всю ширину (поля 10 — у ProductGrid), фото с 152,33 [9321] → 22;
 * - поставщики — карточка-список 10–380 с 144,33 [9322] → 14, поля экрана 10.
 */
const CONTENT = {
  products: 'mt-22',
  suppliers: 'mt-14 px-10',
} as const satisfies Record<FavoritesTab, string>;

export function FavoritesScreen({
  search,
  sort,
  tabs,
  tab,
  onTabChange,
  tabsLabel,
  children,
  emptyText,
  ...props
}: FavoritesScreenProps) {
  const empty = children === null || children === undefined || children === false;
  return (
    <TabScreen {...props}>
      {/* Верх — как у образца 9295 (замеры там же): поля экрана 10, поле 10–326 × 10–62,33,
          сортировка 44 на 336–380 × 14–58 (на 4 ниже верха поля), зазор 10; на 9322 поле
          10–380 (замер `row 36`: правая кромка поля 380). Табы 76,33–130,33 — 14 под полем. */}
      <div className="flex flex-col px-10">
        <div className="mt-10 flex items-start gap-10">
          <SearchField {...search} className="min-w-0 flex-1" />
          {tab === 'products' && <IconButton icon={ArrowUpDown} {...sort} className="mt-4" />}
        </div>
        <SegmentedTabs
          aria-label={tabsLabel}
          tabs={tabs}
          value={tab}
          onValueChange={onTabChange}
          className="mt-14"
        />
      </div>
      {empty ? (
        // Пустое состояние: бокс строки с 236 — 105,67 под табами (образец 9295, [уточнить]).
        <EmptyState className="mt-[105.67px] px-10">{emptyText}</EmptyState>
      ) : (
        <div className={cx('flex flex-col', CONTENT[tab])}>{children}</div>
      )}
    </TabScreen>
  );
}
