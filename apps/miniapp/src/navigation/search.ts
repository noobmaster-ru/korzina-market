// Search-параметры маршрутов (§5.1). Валидаторы без zod — ради веса стартового бандла (§5.3).

/**
 * Шторки открываются поверх текущего экрана через `?sheet=` (§5.1): оплата [решение 11],
 * контакты, сортировка, фильтр поставщиков, в «Настройках» — «Уверены, что хотите уйти?» перед
 * отменой подписки [9441] и её итог «Автопродление отключено» [9443].
 */
export const SHEETS = [
  'payment',
  'contacts',
  'sort',
  'filter',
  'cancel',
  'cancelled',
  'renew',
  'renewed',
] as const;
export type Sheet = (typeof SHEETS)[number];

export interface SheetSearch {
  sheet?: Sheet | undefined;
}

export interface QuerySearch {
  basket_search?: string | undefined;
  source_search?: string | undefined;
  /**
   * Поиск на месте: главная `/home?q=` [9319], каталог и категория — так же (§5.1, §19 п. 38).
   */
  q?: string | undefined;
}

/** Порядок товаров, кроме «Новинок» по умолчанию (§19 п. 35): их в адресе нет. */
export const SORTS = ['price_asc', 'price_desc'] as const;
export type Sort = (typeof SORTS)[number];

export interface SortSearch {
  /** Сортировка списка [9320]: `?sort=price_asc|price_desc`, без параметра — «Новинки». */
  sort?: Sort | undefined;
}

export interface SupplierFilterSearch {
  /**
   * Фильтр поставщиков [9315, 9445]: корневые категории через запятую, `?categories=<id>,<id>`
   * (как у API, §6.2). Нет — все поставщики. Попадает сюда сразу по нажатию чипа (§19 п. 34)
   * и живёт в адресе, как `?sort=`: «назад» со страницы поставщика возвращает тот же фильтр.
   */
  categories?: string | undefined;
}

export interface FavoritesSearch
  extends Omit<QuerySearch, 'source_search' | 'basket_search'>,
    SortSearch {
  /**
   * Таб «Избранного»: `?kind=suppliers` [9322], без параметра — «Товары» [9295, 9321]. Живёт
   * в адресе, как `?sort=`: «назад» со страницы поставщика возвращает тот же таб. `?q=` — «Найти
   * в избранном» в выбранном табе, `?sort=` — порядок товаров (на «Поставщиках» его нет, §6.2).
   */
  kind?: 'suppliers' | undefined;
}

/** Роутер превращает `?q=123` и `?q=true` в число и boolean — возвращаем строку. */
function toText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value === '' ? undefined : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

export function validateSheetSearch(search: Record<string, unknown>): SheetSearch {
  const sheet = toText(search.sheet);
  return { sheet: SHEETS.find((known) => known === sheet) };
}

export function validateQuerySearch(search: Record<string, unknown>): QuerySearch {
  const basket = toText(search.basket_search);
  if (basket && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(basket))
    return { q: undefined, basket_search: basket };
  const id = toText(search.source_search);
  const q = toText(search.q);
  return {
    q: q && !/https?:\/\//i.test(q) ? q.slice(0, 100) : undefined,
    ...(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      ? { source_search: id }
      : {}),
  };
}

export function validateSortSearch(search: Record<string, unknown>): SortSearch {
  const sort = toText(search.sort);
  return { sort: SORTS.find((known) => known === sort) };
}

export function validateFavoritesSearch(search: Record<string, unknown>): FavoritesSearch {
  return {
    q: toText(search.q),
    ...validateSortSearch(search),
    kind: toText(search.kind) === 'suppliers' ? 'suppliers' : undefined,
  };
}

/**
 * `?categories=`: id через запятую, без пустых и повторов. Какие из них — действующие корневые
 * категории, решает экран по дереву bootstrap: устаревшая ссылка не должна давать 400.
 */
export function validateSupplierFilterSearch(
  search: Record<string, unknown>,
): SupplierFilterSearch {
  const ids = filterCategoryIds(toText(search.categories));
  return { categories: ids.length > 0 ? ids.join(',') : undefined };
}

/** id категорий фильтра из `?categories=`. */
export function filterCategoryIds(categories: string | undefined): string[] {
  if (categories === undefined) return [];
  return [...new Set(categories.split(',').map((id) => id.trim()))].filter((id) => id !== '');
}
