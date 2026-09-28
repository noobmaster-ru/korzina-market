// Search-параметры маршрутов (§5.1). Валидаторы без zod — ради веса стартового бандла (§5.3).

/**
 * Шторки открываются поверх текущего экрана через `?sheet=` (§5.1): оплата [решение 11],
 * контакты, сортировка, фильтр поставщиков.
 */
export const SHEETS = ['payment', 'contacts', 'sort', 'filter'] as const;
export type Sheet = (typeof SHEETS)[number];

export interface SheetSearch {
  sheet?: Sheet | undefined;
}

export interface QuerySearch {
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
  return { q: toText(search.q) };
}

export function validateSortSearch(search: Record<string, unknown>): SortSearch {
  const sort = toText(search.sort);
  return { sort: SORTS.find((known) => known === sort) };
}
