// «Избранное», пусто [9295] (PLAN §2.2, §5.1, §12.5): образец экранного шаблона этапа 2, шаг 3.
// Состав: SearchField 316 + IconButton сортировки → SegmentedTabs «Товары N / Поставщики N» →
// EmptyState. Шаблон презентационный: данные, тексты (TEXTS.md) и колбэки — пропсами; роутера,
// запросов и стора нет — их подставит приложение (этап 3.6). BottomNav — в корневом лэйауте.
// [уточнить] Заполненное «Избранное» (9321/9322) и этот экран — один маршрут `/favorites`;
// группа favorites может свести их в общий шаблон, этот остаётся образцом каркаса.
import { ArrowUpDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { IconButton } from '../../controls/IconButton.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { type SegmentedTab, SegmentedTabs } from '../../controls/SegmentedTabs.tsx';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export type FavoritesTab = 'products' | 'suppliers';

export interface FavoritesEmptyScreenProps extends Omit<TabScreenProps, 'children'> {
  /** Поле поиска: плейсхолдер «Найти в избранном», значение и обработчики — от приложения. */
  search: SearchFieldProps;
  /**
   * Кнопка сортировки справа от поиска (9295, 9321). На «Поставщиках» (9322) её нет, поле
   * во всю ширину — тогда `null`. [уточнить] Пустых «Поставщиков» на скриншотах нет.
   */
  sort: (Omit<ComponentProps<'button'>, 'children'> & { 'aria-label': string }) | null;
  /** Табы «Товары» / «Поставщики» со счётчиками. */
  tabs: readonly [SegmentedTab<FavoritesTab>, SegmentedTab<FavoritesTab>];
  tab: FavoritesTab;
  onTabChange?: (tab: FavoritesTab) => void;
  /** Подпись табов для скринридера (на скриншоте её нет). */
  tabsLabel: string;
  /** Текст пустого состояния: «В избранном пока пусто». */
  emptyText: ReactNode;
}

export function FavoritesEmptyScreen({
  search,
  sort,
  tabs,
  tab,
  onTabChange,
  tabsLabel,
  emptyText,
  ...props
}: FavoritesEmptyScreenProps) {
  return (
    // Поля экрана 10 (§12.5: поиск и табы 10–380).
    <TabScreen contentClassName="px-10" {...props}>
      {/* Строка поиска (§12.5, замер 9295): поле 10–326 × 10–62,33 (h 52,33), сортировка 44 на
          336–380 × 14–58 — на 4 ниже верха поля (центры 36,17 и 36: по центру вышло бы 14,17),
          зазор 10. */}
      <div className="mt-10 flex items-start gap-10">
        <SearchField {...search} className="min-w-0 flex-1" />
        {sort && <IconButton icon={ArrowUpDown} {...sort} className="mt-4" />}
      </div>
      {/* Табы 76,33–130,33: 14 под полем (62,33 → 76,33). */}
      <SegmentedTabs
        aria-label={tabsLabel}
        tabs={tabs}
        value={tab}
        onValueChange={onTabChange}
        className="mt-14"
      />
      {/* Пустое состояние: cap ≈240 (§12.5) — бокс строки с 236, то есть 105,67 под табами;
          по центру по горизонтали. [уточнить] Как место считается у конкурента (от табов или от
          экрана) — по одному скриншоту не понять, берём отступ от табов. */}
      <EmptyState className="mt-[105.67px]">{emptyText}</EmptyState>
    </TabScreen>
  );
}
