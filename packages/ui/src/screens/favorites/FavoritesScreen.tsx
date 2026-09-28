// «Избранное» (PLAN §2.2, §5.1, §12.5; этап 3.6): один маршрут `/favorites` — табы «Товары N /
// Поставщики N», пусто [9295] или заполнено [9321 товары, 9322 поставщики]. Каркас и отступы верха —
// образец infra `screens/favorites-empty` (9295), здесь добавлены заполненные табы и состояния.
// Состав: SearchField + IconButton сортировки (только на «Товарах»: на 9322 её нет, поле во всю
// ширину) → SegmentedTabs → панель таба: сетка товаров (ProductGrid) или список поставщиков
// (SupplierList), текст состояния (EmptyState), а у поставщиков без доступа — SubscribeCard.
// Шаблон презентационный: карточки, строки, тексты (TEXTS.md «Избранное») и колбэки — пропсами;
// поиск, сортировку, счётчики и виртуализацию списка делает приложение. BottomNav — в корневом
// лэйауте.
import { ArrowUpDown } from 'lucide-react';
import { type ComponentProps, type ReactNode, type Ref, useId } from 'react';
import { SubscribeCard, type SubscribeCardProps } from '../../cards/SubscribeCard.tsx';
import { SupplierList } from '../../cards/SupplierList.tsx';
import { IconButton } from '../../controls/IconButton.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { type SegmentedTab, SegmentedTabs } from '../../controls/SegmentedTabs.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { hasStateText, ProductResults } from '../_layout/ProductResults.tsx';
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
   * Контент активного таба: карточки `ProductCard` (товары) или строки `SupplierRow`
   * (поставщики), при загрузке — скелетоны. Сетку и список ставит шаблон.
   */
  children?: ReactNode;
  /** Список поставщиков (`ul`): от его верха приложение считает строки виртуализации. */
  listRef?: Ref<HTMLUListElement>;
  /** Под сеткой или списком: подгрузка следующей страницы (keyset по 30, §6.2). */
  footer?: ReactNode;
  /**
   * Текст вместо сетки или списка: «В избранном пока пусто» [9295]; ничего не нашлось по запросу
   * и ошибка загрузки — заглушки приложения (TEXTS.md) на том же месте [уточнить].
   */
  stateText?: ReactNode;
  /** `aria-busy` сетки или списка, пока грузится первая страница. */
  busy?: boolean;
  /**
   * Поставщики без доступа (решение 5; §6.2: избранные поставщики — только с доступом): на табе
   * «Поставщики» вместо списка — SubscribeCard [9326] с кнопкой «Оформить подписку». Скриншота
   * нет [уточнить], тексты — заглушки приложения (TEXTS.md).
   */
  locked?: Omit<SubscribeCardProps, 'className'> | undefined;
}

/**
 * Текст состояния: бокс строки с 236 (cap ≈240) [9295] — 105,67 под табами (низ табов 130,33).
 * [уточнить] Как место считается у конкурента (от табов или от экрана) — по одному скриншоту
 * не понять, берём отступ от табов.
 */
const STATE_OFFSET = 'mt-[105.67px]';

export function FavoritesScreen({
  search,
  sort,
  tabs,
  tab,
  onTabChange,
  tabsLabel,
  children,
  listRef,
  footer,
  stateText,
  busy,
  locked,
  ...props
}: FavoritesScreenProps) {
  // Панель таба связана с его кнопкой (WAI-ARIA Tabs): в DOM только панель выбранного таба.
  const id = useId();
  const tabId = (value: FavoritesTab) => `${id}-${value}`;
  const panelId = `${id}-panel`;
  const wire = (item: SegmentedTab<FavoritesTab>): SegmentedTab<FavoritesTab> => ({
    ...item,
    id: tabId(item.value),
    panelId: item.value === tab ? panelId : undefined,
  });
  const [first, second] = tabs;

  // Панель под табами (низ табов 130,33): товары — сетка на всю ширину (поля 10 — у ProductGrid),
  // фото с 152,33 [9321] → 22; поставщики — карточка-список 10–380 с 144,33 [9322] → 14, поля
  // экрана 10.
  let panel: ReactNode;
  if (tab === 'products') {
    panel = (
      <ProductResults
        gutter={10}
        footer={footer}
        stateText={stateText}
        busy={busy}
        className="mt-22"
        stateClassName={STATE_OFFSET}
      >
        {children}
      </ProductResults>
    );
  } else if (locked) {
    // На месте списка: 10–380 с 144,33 [уточнить].
    panel = <SubscribeCard {...locked} className="mt-14" />;
  } else if (hasStateText(stateText)) {
    panel = <EmptyState className={STATE_OFFSET}>{stateText}</EmptyState>;
  } else {
    panel = (
      <>
        <SupplierList ref={listRef} aria-busy={busy || undefined} className="mt-14">
          {children}
        </SupplierList>
        {footer}
      </>
    );
  }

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
          tabs={[wire(first), wire(second)]}
          value={tab}
          onValueChange={onTabChange}
          className="mt-14"
        />
      </div>
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(tab)}
        className={cx('flex flex-col', tab === 'suppliers' && 'px-10')}
      >
        {panel}
      </div>
    </TabScreen>
  );
}
