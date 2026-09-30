import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { SupplierDto } from '@tema/contracts';
import { EmptyState, SupplierRow, SupplierRowSkeleton } from '@tema/ui';
import { SuppliersScreen } from '@tema/ui/screens';
import { type ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { hasAccessNow, isPaymentRequired } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useApi } from '../../api/catalog.ts';
import { suppliersQuery } from '../../api/suppliers.ts';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useSupplierFavorites } from '../../favorites/favorites.ts';
import { filterCategoryIds, type Sheet } from '../../navigation/search.ts';
import { preloadPaywall } from '../../shell/Paywall.tsx';
import { usePane, useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { useVirtualRows, type VirtualRow } from '../../suppliers/virtual-rows.tsx';
import { BACK_LABEL, STATE_TEXTS, SUPPLIERS_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { LoadMore } from '../../ui/LoadMore.tsx';
import { photoSources } from '../../ui/Picture.tsx';
import { CategoryPickerSheet } from '../../ui/sheets.tsx';

// Поставщики (PLAN §2.2, этап 3.5) [9314; прокручено — 9316]: шапка, карточка фильтра и список —
// 400–500 строк, виртуализирован (§5.1, suppliers/virtual-rows.tsx), страницы по 30 (§6.2).
// Фильтр — корневые категории из дерева bootstrap, шторка «Категории» `?sheet=filter` [9315;
// с выбором — 9445], логика ИЛИ. Выбор применяется сразу, как у конкурента (решение заказчика
// 30.09.2026): чип шторки меняет адрес `?categories=`, список под шторкой уже отфильтрован.
// «Сбросить» — в шапке шторки и последним чипом карточки [9446]: снимает весь фильтр.
// Закрыто доступом (решение 5): без доступа (по данным старта или по ответу 402) вместо фильтра
// и списка — карточка подписки, её кнопка открывает шторку оплаты.

/** Скелетоны: экран строк, пока идёт первая страница, и две под списком при подгрузке. */
const FIRST_PAGE_SKELETONS = 6;
const NEXT_PAGE_SKELETONS = 2;
/** Строки первого экрана (9314: пять): аватары — сразу и с приоритетом (§5.3). */
const FIRST_SCREEN_ROWS = 5;

interface SuppliersSearch {
  categories?: string | undefined;
  sheet?: Sheet | undefined;
}

export function SuppliersPage() {
  const screen = useScreen('/$tab/suppliers');
  const { tab, active } = screen;
  const { entry } = usePane();
  const api = useApi();
  const navigate = useNavigate();
  const { back, openPaywall } = useShell();
  const boot = useBootstrap().data;
  const favorites = useSupplierFavorites();

  // Фильтр из адреса — только действующие корневые категории, в порядке каталога: у устаревшей
  // ссылки лишние id отбрасываются, а не превращаются в 400.
  const roots = boot?.catalog.categories ?? [];
  const requested = new Set(filterCategoryIds(screen.search.categories));
  const selected = roots.filter((category) => requested.has(category.id));
  const selectedIds = selected.map((category) => category.id);
  const filterKey = selectedIds.join(',');

  // Доступа точно нет — по данным старта: список не запрашиваем. Пока данных нет или доступ
  // кончился уже после старта, решает сервер (402).
  const noAccess = boot !== undefined && !hasAccessNow(boot.access);
  const suppliers = useInfiniteQuery({
    ...suppliersQuery(api, selectedIds),
    enabled: boot !== undefined && !noAccess,
    // Смена фильтра: прежний список виден, пока грузится новый, — без мигания скелетонов.
    placeholderData: keepPreviousData,
  });
  const locked = noAccess || isPaymentRequired(suppliers.error);
  const items = suppliers.data?.pages.flatMap((page) => page.items) ?? [];
  // Карточка подписки на экране: чанк шторок — заранее, к нажатию шторка оплаты уже готова.
  useEffect(() => {
    if (locked) preloadPaywall();
  }, [locked]);

  const replaceSearch = (update: (prev: SuppliersSearch) => SuppliersSearch) => {
    void navigate({ to: '/$tab/suppliers', params: { tab }, search: update, replace: true });
  };

  // Шторка скрытого таба закрыта (shell/screen-context.tsx).
  const sheetOpen = active && !locked && screen.search.sheet === 'filter';
  const setCategories = (ids: readonly string[]) => {
    replaceSearch((prev) => ({ ...prev, categories: ids.length > 0 ? ids.join(',') : undefined }));
  };
  const openSheet = () => replaceSearch((prev) => ({ ...prev, sheet: 'filter' }));
  const closeSheet = () => replaceSearch((prev) => ({ ...prev, sheet: undefined }));

  // Скролл-контейнер экрана: для виртуализации и прокрутки к началу при смене фильтра.
  const element = useRef<HTMLElement | null>(null);
  const { scrollRef } = screen;
  const ref = useCallback(
    (node: HTMLElement | null) => {
      element.current = node;
      return scrollRef(node);
    },
    [scrollRef],
  );
  const virtual = useVirtualRows({
    items,
    getKey: (supplier: SupplierDto) => supplier.id,
    getScrollElement: () => element.current,
    instanceKey: entry.key,
  });

  // Другой фильтр — список сначала. Первый показ не трогаем: там прокрутку возвращает память
  // экрана (shell/scroll-memory.ts).
  const shownFilter = useRef(filterKey);
  useLayoutEffect(() => {
    if (shownFilter.current === filterKey) return;
    shownFilter.current = filterKey;
    if (element.current) element.current.scrollTop = 0;
  }, [filterKey]);

  const row = (supplier: SupplierDto, index: number, props: VirtualRow<SupplierDto>['props']) => (
    <SupplierRow
      key={supplier.id}
      {...props}
      name={supplier.name}
      description={supplier.description ?? undefined}
      avatarSrc={supplier.avatar ? photoSources(supplier.avatar) : null}
      avatarPriority={index < FIRST_SCREEN_ROWS}
      favorite={favorites.isFavorite(supplier.id)}
      favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
      onFavoriteChange={() => favorites.toggle(supplier.id)}
      onOpen={() =>
        void navigate({ to: '/$tab/s/$supplierId', params: { tab, supplierId: supplier.id } })
      }
    />
  );

  let rows: ReactNode = null;
  let footer: ReactNode = null;
  let stateText: string | undefined;
  const pending = boot === undefined || (!locked && suppliers.isPending);
  // Без доступа — ни строк, ни текста: карточку подписки ставит шаблон (`locked`).
  if (!locked) {
    if (pending) {
      rows = skeletons(FIRST_PAGE_SKELETONS, (key) => <SupplierRowSkeleton key={key} />);
    } else if (items.length === 0) {
      stateText = suppliers.isError
        ? errorText(suppliers.error)
        : selectedIds.length > 0
          ? STATE_TEXTS.suppliersFilterEmpty
          : STATE_TEXTS.suppliersEmpty;
    } else {
      rows = [
        virtual.before,
        ...virtual.rows.map(({ item, index, props }) => row(item, index, props)),
        virtual.after,
        ...(suppliers.isFetchingNextPage
          ? skeletons(NEXT_PAGE_SKELETONS, (key) => <SupplierRowSkeleton key={key} />)
          : []),
      ];
      footer = suppliers.isFetchNextPageError ? (
        // Скриншота нет [уточнить]: строка под списком, стиль — пустого «Избранного» [9295].
        <EmptyState className="mt-24">{errorText(suppliers.error)}</EmptyState>
      ) : (
        <LoadMore
          // Пока виден прежний список (смена фильтра), его курсор новому фильтру не годится.
          enabled={
            suppliers.hasNextPage && !suppliers.isFetchingNextPage && !suppliers.isPlaceholderData
          }
          loaded={items.length}
          onLoad={() => void suppliers.fetchNextPage()}
        />
      );
    }
  }

  return (
    <>
      <SuppliersScreen
        ref={ref}
        title={SUPPLIERS_TEXTS.title}
        backLabel={BACK_LABEL}
        onBack={back}
        filter={{
          label: SUPPLIERS_TEXTS.filter.label,
          buttonLabel: SUPPLIERS_TEXTS.filter.button,
          onFiltersClick: openSheet,
          ...(selected.length === 0
            ? {
                title: SUPPLIERS_TEXTS.filter.all,
                subtitle: SUPPLIERS_TEXTS.filter.allSubtitle,
              }
            : {
                // С выбором [9446]: «3 выбрано», под текстом — чипы категорий и «Сбросить».
                title: SUPPLIERS_TEXTS.filter.selected(selected.length),
                subtitle: SUPPLIERS_TEXTS.filter.selectedSubtitle,
                chips: selected.map((category) => ({ key: category.id, label: category.title })),
                reset: { label: SUPPLIERS_TEXTS.reset, onClick: () => setCategories([]) },
              }),
        }}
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
        stateText={stateText}
        busy={pending}
        footer={footer}
      >
        {rows}
      </SuppliersScreen>
      {/* Шторка — отдельным чанком (ui/sheets.tsx): список уже на экране, пока она грузится. */}
      <Suspense fallback={null}>
        <CategoryPickerSheet
          open={sheetOpen}
          onOpenChange={(open) => {
            if (!open) closeSheet();
          }}
          title={SUPPLIERS_TEXTS.sheet.title}
          subtitle={
            selectedIds.length === 0
              ? SUPPLIERS_TEXTS.sheet.subtitle
              : SUPPLIERS_TEXTS.filter.selected(selectedIds.length)
          }
          // Чипы — корневые категории каталога [9315]: «Поставщики» и «Акции» — плитки, не категории.
          categories={roots.map((category) => ({ id: category.id, label: category.title }))}
          selectedIds={selectedIds}
          onChange={setCategories}
          resetLabel={SUPPLIERS_TEXTS.reset}
          onReset={() => setCategories([])}
        />
      </Suspense>
    </>
  );
}
