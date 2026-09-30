import { lazy } from 'react';

// Шторки (`@tema/ui/sheets`) стоят на Base UI Drawer — отдельный чанк: по PLAN §5.3 Drawer не
// лежит в чанке маршрута. Экран рендерит шторку сразу, закрытой, внутри <Suspense>: чанк
// догружается, пока экран уже показан, и к первому нажатию обычно готов. Открыли раньше — шторка
// появится, как только чанк придёт (открытие живёт в `?sheet=`).

const loadSheets = () => import('@tema/ui/sheets');

/**
 * Загрузить чанк шторок заранее — когда шторка, скорее всего, понадобится (кнопка «Оформить
 * подписку» на экране): к нажатию она откроется без ожидания.
 */
export function preloadSheets(): void {
  void loadSheets();
}

/** Шторка сортировки [9320]. */
export const SortSheet = lazy(() => loadSheets().then((sheets) => ({ default: sheets.SortSheet })));

/** Шторка контактов поставщика [9303]. */
export const SupplierContactsSheet = lazy(() =>
  loadSheets().then((sheets) => ({ default: sheets.SupplierContactsSheet })),
);

/** Шторка «Категории» — фильтр поставщиков [9315]. */
export const CategoryPickerSheet = lazy(() =>
  loadSheets().then((sheets) => ({ default: sheets.CategoryPickerSheet })),
);

/** Шторка оплаты [решение 11]. */
export const PaywallSheet = lazy(() =>
  loadSheets().then((sheets) => ({ default: sheets.PaywallSheet })),
);

/** «Уверены, что хотите уйти?» перед отменой подписки в «Настройках» [9441]. */
export const ConfirmSheet = lazy(() =>
  loadSheets().then((sheets) => ({ default: sheets.ConfirmSheet })),
);

/** «Автопродление отключено» — итог отмены подписки [9443]. */
export const SuccessSheet = lazy(() =>
  loadSheets().then((sheets) => ({ default: sheets.SuccessSheet })),
);
