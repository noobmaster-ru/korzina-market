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

export interface HomeSearch {
  /** Поиск на месте, `/home?q=` [9319]. */
  q?: string | undefined;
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

export function validateHomeSearch(search: Record<string, unknown>): HomeSearch {
  return { q: toText(search.q) };
}
