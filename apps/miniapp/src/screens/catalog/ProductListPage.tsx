import {
  type InfiniteData,
  type UseInfiniteQueryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ProductPage, ProductSort } from '@tema/contracts';
import { ProductListScreen } from '@tema/ui/screens';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useBootstrap } from '../../api/bootstrap.ts';
import {
  categoryProductsQuery,
  categoryQuery,
  hotListQuery,
  promoProductsQuery,
  useApi,
} from '../../api/catalog.ts';
import { findCategory } from '../../catalog/categories.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { type ProductGridTexts, productGridContent } from '../../catalog/product-grid.tsx';
import { SORT_OPTIONS } from '../../catalog/sort.ts';
import type { Sheet, Sort } from '../../navigation/search.ts';
import { type Screen, useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, CATALOG_TEXTS, SORT_TEXTS, STATE_TEXTS } from '../../texts.ts';
import { SortSheet } from '../../ui/sheets.tsx';

// Списки товаров (PLAN §2.2, этап 3.3): подкатегория или «Все товары» [9300] и «Акции» [9318] —
// один экран. Порядок — `?sort=` (по умолчанию «Новинки», §19 п. 35), выбирается в шторке
// `?sheet=sort` [9320]. Шторка открывается и закрывается заменой адреса: это состояние экрана,
// а не шаг истории — «назад» на экране ведёт к предыдущему экрану таба, а не закрывает шторку.

interface ListSearch {
  sort?: Sort | undefined;
  sheet?: Sheet | undefined;
}

type ListScreen = Pick<Screen<'/$tab/promo'>, 'tab' | 'active' | 'scrollRef'> & {
  search: ListSearch;
};

interface ProductListPageProps {
  screen: ListScreen;
  /** Заголовок: подкатегория, категория («Все товары» её), «Акции» [9448, 9464]. */
  title: string;
  query: (
    sort: ProductSort,
  ) => UseInfiniteQueryOptions<
    ProductPage,
    Error,
    InfiniteData<ProductPage>,
    readonly unknown[],
    string | undefined
  >;
  texts: ProductGridTexts;
  /** Точки на фото: `xs` — «Акции» [9318]. */
  dots?: 'sm' | 'xs';
  /** Старая цена и скидка на карточках — только «Акции» (§19 п. 32). */
  discounts?: boolean;
  /** Правка search экрана заменой записи истории (навигация на свой маршрут). */
  replaceSearch: (update: (prev: ListSearch) => ListSearch) => void;
}

function ProductListPage({
  screen,
  title,
  query,
  texts,
  dots,
  discounts,
  replaceSearch,
}: ProductListPageProps) {
  const { back } = useShell();
  const cards = useProductCards(screen.tab, { dots, discounts });
  const sort: ProductSort = screen.search.sort ?? 'new';
  const products = useInfiniteQuery(query(sort));
  const grid = productGridContent(products, cards.card, texts);

  // Другой порядок — список сначала. Первый показ не трогаем: там прокрутку возвращает память
  // экрана (shell/scroll-memory.ts).
  const element = useRef<HTMLElement | null>(null);
  const { scrollRef } = screen;
  const ref = useCallback(
    (node: HTMLElement | null) => {
      element.current = node;
      return scrollRef(node);
    },
    [scrollRef],
  );
  const shownSort = useRef(sort);
  useLayoutEffect(() => {
    if (shownSort.current === sort) return;
    shownSort.current = sort;
    if (element.current) element.current.scrollTop = 0;
  }, [sort]);

  const closeSheet = () => replaceSearch((prev) => ({ ...prev, sheet: undefined }));

  return (
    <>
      <ProductListScreen
        ref={ref}
        title={title}
        backLabel={BACK_LABEL}
        onBack={back}
        sort={{
          'aria-label': SORT_TEXTS.label,
          onClick: () => replaceSearch((prev) => ({ ...prev, sheet: 'sort' })),
        }}
        stateText={grid.stateText}
        footer={grid.footer}
        busy={grid.busy}
      >
        {grid.results}
      </ProductListScreen>
      {/* Шторка — отдельным чанком (ui/sheets.tsx): список уже на экране, пока она грузится. */}
      <Suspense fallback={null}>
        <SortSheet
          // Шторка скрытого таба закрыта (shell/screen-context.tsx).
          open={screen.active && screen.search.sheet === 'sort'}
          onOpenChange={(open) => {
            if (!open) closeSheet();
          }}
          title={SORT_TEXTS.title}
          options={SORT_OPTIONS}
          value={sort}
          // Выбор закрывает шторку: пункт один, подтверждать нечего [уточнить по видео].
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

/**
 * Товары подкатегории или «Все товары» категории [9300]: `/$tab/c/$categoryId/$subId`. Заголовок —
 * название подкатегории [9448, 9460], у «Все товары» (`$subId` — сама категория) — название
 * категории [9464] (решение заказчика 30.09.2026).
 */
export function CategoryProductsPage() {
  const screen = useScreen('/$tab/c/$categoryId/$subId');
  const { tab } = screen;
  const { categoryId, subId } = screen.params;
  const api = useApi();
  const navigate = useNavigate();
  const boot = useBootstrap().data;
  const all = subId === categoryId;
  const node = boot ? findCategory(boot.catalog.categories, subId) : undefined;
  // Категории нет в дереве bootstrap — название с сервера.
  const fetched = useQuery({
    ...categoryQuery(api, subId),
    enabled: boot !== undefined && node === undefined,
  });
  const title = node?.title ?? fetched.data?.title ?? '';

  // Ссылка со старой категорией в пути (подкатегорию перенесли в админке): заменяем адрес на её
  // нынешнюю категорию — иначе «назад» без истории (родитель по пути) открыл бы чужую.
  const parentId = all ? null : (node?.parentId ?? null);
  useEffect(() => {
    if (parentId === null || parentId === categoryId) return;
    void navigate({
      to: '/$tab/c/$categoryId/$subId',
      params: { tab, categoryId: parentId, subId },
      search: (prev) => prev,
      replace: true,
    });
  }, [parentId, categoryId, subId, tab, navigate]);

  return (
    <ProductListPage
      screen={screen}
      title={title}
      query={(sort) => categoryProductsQuery(api, subId, sort)}
      texts={{ empty: STATE_TEXTS.categoryEmpty, notFound: STATE_TEXTS.categoryNotFound }}
      replaceSearch={(update) => {
        void navigate({
          to: '/$tab/c/$categoryId/$subId',
          params: { tab, categoryId, subId },
          search: update,
          replace: true,
        });
      }}
    />
  );
}

/** «Акции» [9318]: `/$tab/promo` — товары со старой ценой (§19 п. 31), точки xs. */
export function PromoPage() {
  const screen = useScreen('/$tab/promo');
  const { tab } = screen;
  const api = useApi();
  const navigate = useNavigate();

  return (
    <ProductListPage
      screen={screen}
      title={CATALOG_TEXTS.promo}
      query={(sort) => promoProductsQuery(api, sort)}
      texts={{ empty: STATE_TEXTS.promoEmpty }}
      dots="xs"
      discounts
      replaceSearch={(update) => {
        void navigate({ to: '/$tab/promo', params: { tab }, search: update, replace: true });
      }}
    />
  );
}

/**
 * «Горячие предложения» [9455]: `/$tab/hot` — все товары с флагом Hot (§19 п. 43), по шеврону
 * блока «ТОП товары недели» главной [9451]. Бейджи Hot — у всех карточек, как на эталоне.
 */
export function HotPage() {
  const screen = useScreen('/$tab/hot');
  const { tab } = screen;
  const api = useApi();
  const navigate = useNavigate();

  return (
    <ProductListPage
      screen={screen}
      title={CATALOG_TEXTS.hot}
      query={(sort) => hotListQuery(api, sort)}
      texts={{ empty: STATE_TEXTS.hotEmpty }}
      replaceSearch={(update) => {
        void navigate({ to: '/$tab/hot', params: { tab }, search: update, replace: true });
      }}
    />
  );
}
