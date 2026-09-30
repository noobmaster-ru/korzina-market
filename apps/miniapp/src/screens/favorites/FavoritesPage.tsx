import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ProductSort, SupplierDto } from '@tema/contracts';
import { EmptyState, SupplierRow, SupplierRowSkeleton } from '@tema/ui';
import { FavoritesScreen, type FavoritesTab } from '@tema/ui/screens';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasAccessNow, isPaymentRequired } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useApi } from '../../api/catalog.ts';
import { favoriteProductsQuery, favoriteSuppliersQuery } from '../../api/favorites.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import {
  type ProductGridContent,
  productGridContent,
  skeletons,
} from '../../catalog/product-grid.tsx';
import { useSearchField } from '../../catalog/search.tsx';
import { SORT_OPTIONS } from '../../catalog/sort.ts';
import { useFavoriteIds, useSupplierFavorites } from '../../favorites/favorites.ts';
import type { FavoritesSearch, SheetSearch } from '../../navigation/search.ts';
import { preloadPaywall } from '../../shell/Paywall.tsx';
import { usePane, useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { useVirtualRows } from '../../suppliers/virtual-rows.tsx';
import { FAVORITES_TEXTS, SORT_TEXTS, STATE_TEXTS, SUPPLIERS_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { LoadMore } from '../../ui/LoadMore.tsx';
import { photoSources } from '../../ui/Picture.tsx';
import { SortSheet } from '../../ui/sheets.tsx';

// Избранное (PLAN §2.2, этап 3.6) [пусто — 9295; товары — 9321; поставщики — 9322]: «Найти
// в избранном», табы «Товары N / Поставщики N» и список выбранного таба с сервера (§6.2),
// страницы по 30. Счётчики табов — из bootstrap, как бейдж нав-бара (товары + поставщики, §6.1
// п. 2). Таб, запрос и порядок живут в адресе: `?kind=suppliers`, `?q=`, `?sort=` — шторка
// `?sheet=sort` [9320], только у товаров. Товар и поставщик открываются в стеке таба:
// `/favorites/p/$id`, `/favorites/s/$id` (§5.1).
// Поставщики — только с доступом (решение 5): без доступа (по данным старта или по ответу 402)
// на их табе — карточка подписки, её кнопка открывает шторку оплаты.
//
// Снятое здесь сердце оставляет карточку на месте до конца просмотра: её можно вернуть, и сетка
// не сдвигается под пальцем (у конкурента не видно; решение заказчика, §19 п. 45). Со следующего
// показа — возврат на таб, «назад», другой таб «Избранного», запрос или порядок — список
// показывает только то, что есть в наборе избранного bootstrap: по нему же ставятся сердца
// и счётчики, и снятое не мелькает, пока список перечитывается.

/** Скелетоны строк поставщиков: первая страница и подгрузка следующей. */
const FIRST_PAGE_SKELETONS = 3;
const NEXT_PAGE_SKELETONS = 2;
/** Строки первого экрана (9322: список с 144,33 — пять строк): аватары сразу и с приоритетом. */
const FIRST_SCREEN_ROWS = 5;

type PageSearch = FavoritesSearch & SheetSearch;

/** Снятые с избранного за просмотр: `view` — таб, запрос и порядок, при которых их сняли. */
interface Kept {
  view: string;
  ids: ReadonlySet<string>;
}

const NOTHING_KEPT: Kept = { view: '', ids: new Set() };

export function FavoritesPage() {
  const screen = useScreen('/favorites');
  const { tab, active } = screen;
  const { entry } = usePane();
  const api = useApi();
  const navigate = useNavigate();
  const { openPaywall } = useShell();
  const boot = useBootstrap().data;

  const kind: FavoritesTab = screen.search.kind ?? 'products';
  const sort: ProductSort = screen.search.sort ?? 'new';
  // «Найти в избранном» — от 1 символа, пробелы по краям не в счёт (@tema/contracts, §19 п. 46).
  const q = screen.search.q?.trim() || undefined;
  const count = boot?.favorites[kind];

  const replaceSearch = (update: (prev: PageSearch) => PageSearch) => {
    void navigate({ to: '/favorites', search: update, replace: true });
  };
  const search = useSearchField(
    screen.search.q,
    (next) => replaceSearch((prev) => ({ ...prev, q: next })),
    FAVORITES_TEXTS.searchPlaceholder,
  );

  // Снятое за этот просмотр остаётся на месте. Другой таб, запрос или порядок — новый просмотр;
  // показ экрана (и возврат на таб: <Activity> снова запускает эффекты) — тоже.
  const view = `${kind} ${q ?? ''} ${sort}`;
  const [kept, setKept] = useState(NOTHING_KEPT);
  const keptIds = kept.view === view ? kept.ids : NOTHING_KEPT.ids;
  const keep = (id: string) =>
    setKept((prev) => ({
      view,
      ids: new Set(prev.view === view ? prev.ids : undefined).add(id),
    }));
  useLayoutEffect(() => {
    setKept(NOTHING_KEPT);
  }, []);

  const productIds = useFavoriteIds('products');
  const cards = useProductCards(tab, { onFavoriteToggle: keep });
  const supplierFavorites = useSupplierFavorites();

  // Смена запроса или порядка: прежний список виден, пока грузится новый, — без мигания.
  const products = useInfiniteQuery({
    ...favoriteProductsQuery(api, q, sort),
    enabled: kind === 'products',
    placeholderData: keepPreviousData,
  });
  // Доступа точно нет — по данным старта: поставщиков не запрашиваем. Пока данных нет или доступ
  // кончился уже после старта, решает сервер (402).
  const noAccess = boot !== undefined && !hasAccessNow(boot.access);
  const suppliers = useInfiniteQuery({
    ...favoriteSuppliersQuery(api, q),
    enabled: kind === 'suppliers' && boot !== undefined && !noAccess,
    placeholderData: keepPreviousData,
  });
  const locked = kind === 'suppliers' && (noAccess || isPaymentRequired(suppliers.error));
  // Карточка подписки на экране: чанк шторок — заранее, к нажатию шторка оплаты уже готова.
  useEffect(() => {
    if (locked) preloadPaywall();
  }, [locked]);

  // Пусто и с запросом — «не найдены» [9461]; избранное пусто вовсе — «пока пусто» [9295].
  const emptyText =
    q !== undefined && count !== undefined && count > 0
      ? kind === 'suppliers'
        ? STATE_TEXTS.suppliersSearchEmpty
        : STATE_TEXTS.searchEmpty
      : FAVORITES_TEXTS.empty;

  // Скролл-контейнер экрана: для виртуализации и прокрутки к началу при смене таба и порядка.
  const element = useRef<HTMLElement | null>(null);
  const { scrollRef } = screen;
  const ref = useCallback(
    (node: HTMLElement | null) => {
      element.current = node;
      return scrollRef(node);
    },
    [scrollRef],
  );
  const list = `${kind} ${sort}`;
  const shownList = useRef(list);
  useLayoutEffect(() => {
    if (shownList.current === list) return;
    shownList.current = list;
    if (element.current) element.current.scrollTop = 0;
  }, [list]);

  // Поставщики — виртуализированный список, как на их экране (§5.1).
  const loadedSuppliers = suppliers.data?.pages.flatMap((page) => page.items) ?? [];
  const supplierItems = loadedSuppliers.filter(
    (supplier) => supplierFavorites.isFavorite(supplier.id) || keptIds.has(supplier.id),
  );
  const virtual = useVirtualRows({
    items: supplierItems,
    getKey: (supplier: SupplierDto) => supplier.id,
    getScrollElement: () => element.current,
    instanceKey: entry.key,
  });

  let content: ProductGridContent;
  if (kind === 'products') {
    content =
      // Избранное пусто по данным старта — сразу текст, без скелетонов.
      products.isPending && count === 0
        ? { results: null, stateText: FAVORITES_TEXTS.empty }
        : productGridContent(
            products,
            cards.card,
            { empty: emptyText },
            (item) => productIds.has(item.id) || keptIds.has(item.id),
          );
  } else if (locked) {
    // Ни строк, ни текста: карточку подписки ставит шаблон (`locked`).
    content = { results: null };
  } else if (supplierItems.length > 0) {
    content = {
      results: [
        virtual.before,
        ...virtual.rows.map(({ item: supplier, index, props }) => (
          <SupplierRow
            key={supplier.id}
            {...props}
            name={supplier.name}
            description={supplier.description ?? undefined}
            avatarSrc={supplier.avatar ? photoSources(supplier.avatar) : null}
            avatarPriority={index < FIRST_SCREEN_ROWS}
            favorite={supplierFavorites.isFavorite(supplier.id)}
            favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
            onFavoriteChange={() => {
              keep(supplier.id);
              supplierFavorites.toggle(supplier.id);
            }}
            onOpen={() =>
              void navigate({ to: '/$tab/s/$supplierId', params: { tab, supplierId: supplier.id } })
            }
          />
        )),
        virtual.after,
        ...(suppliers.isFetchingNextPage
          ? skeletons(NEXT_PAGE_SKELETONS, (key) => <SupplierRowSkeleton key={key} />)
          : []),
      ],
      footer: suppliers.isFetchNextPageError ? (
        // Скриншота нет [уточнить]: строка под списком, стиль — пустого «Избранного» [9295].
        <EmptyState className="mt-24">{errorText(suppliers.error)}</EmptyState>
      ) : (
        <LoadMore
          // Пока виден прежний список (смена запроса), его курсор новому не годится.
          enabled={
            suppliers.hasNextPage && !suppliers.isFetchingNextPage && !suppliers.isPlaceholderData
          }
          loaded={loadedSuppliers.length}
          onLoad={() => void suppliers.fetchNextPage()}
        />
      ),
    };
  } else if (suppliers.isPending) {
    content =
      count === 0
        ? { results: null, stateText: FAVORITES_TEXTS.empty }
        : {
            results: skeletons(FIRST_PAGE_SKELETONS, (key) => <SupplierRowSkeleton key={key} />),
            busy: true,
          };
  } else {
    content = {
      results: null,
      stateText: suppliers.isError ? errorText(suppliers.error) : emptyText,
    };
  }

  const sheetOpen = active && kind === 'products' && screen.search.sheet === 'sort';
  const closeSheet = () => replaceSearch((prev) => ({ ...prev, sheet: undefined }));

  return (
    <>
      <FavoritesScreen
        ref={ref}
        search={search}
        sort={{
          'aria-label': SORT_TEXTS.label,
          onClick: () => replaceSearch((prev) => ({ ...prev, sheet: 'sort' })),
        }}
        tabs={[
          {
            value: 'products',
            label: FAVORITES_TEXTS.tabs.products,
            count: boot?.favorites.products ?? 0,
          },
          {
            value: 'suppliers',
            label: FAVORITES_TEXTS.tabs.suppliers,
            count: boot?.favorites.suppliers ?? 0,
          },
        ]}
        tab={kind}
        onTabChange={(next) =>
          replaceSearch((prev) => ({
            ...prev,
            kind: next === 'suppliers' ? 'suppliers' : undefined,
            sheet: undefined,
          }))
        }
        tabsLabel={FAVORITES_TEXTS.tabsLabel}
        stateText={content.stateText}
        busy={content.busy}
        footer={content.footer}
        locked={
          locked
            ? {
                title: SUPPLIERS_TEXTS.locked.title,
                children: SUPPLIERS_TEXTS.locked.text,
                action: SUPPLIERS_TEXTS.locked.action,
                onSubscribe: openPaywall,
              }
            : undefined
        }
      >
        {content.results}
      </FavoritesScreen>
      {/* Шторка — отдельным чанком (ui/sheets.tsx): список уже на экране, пока она грузится. */}
      <Suspense fallback={null}>
        <SortSheet
          // Шторка скрытого таба закрыта (shell/screen-context.tsx).
          open={sheetOpen}
          onOpenChange={(open) => {
            if (!open) closeSheet();
          }}
          title={SORT_TEXTS.title}
          options={SORT_OPTIONS}
          value={sort}
          onValueChange={(value) =>
            replaceSearch((prev) => ({
              ...prev,
              sort: value === 'new' ? undefined : value,
              sheet: undefined,
            }))
          }
        />
      </Suspense>
    </>
  );
}
