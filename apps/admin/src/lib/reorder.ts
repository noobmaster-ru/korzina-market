// Порядок перетаскиванием (§11, dnd-kit). Чистая логика: какой порядок отправить в
// `PUT /<ресурс>/order` (`reorderBodySchema`: id в нужном порядке, `sort_order` станет индексом).

export interface Identified {
  readonly id: string;
}

/** Копия массива с элементом, перенесённым с `from` на `to` (как `arrayMove` dnd-kit). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  if (from < 0 || from >= result.length || to < 0 || to >= result.length || from === to) {
    return result;
  }
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved as T);
  return result;
}

/**
 * Итог перетаскивания `activeId` на место `overId`. `null` — порядок не изменился (бросили
 * на место, мимо списка или id не из этого набора): запрос не нужен.
 */
export function reorderById<T extends Identified>(
  items: readonly T[],
  activeId: string,
  overId: string | null | undefined,
): T[] | null {
  if (overId === null || overId === undefined || activeId === overId) {
    return null;
  }
  const from = items.findIndex((item) => item.id === activeId);
  const to = items.findIndex((item) => item.id === overId);
  if (from === -1 || to === -1) {
    return null;
  }
  return moveItem(items, from, to);
}

/** Тело `PUT …/order`. */
export function orderBody(items: readonly Identified[]): { ids: string[] } {
  return { ids: items.map((item) => item.id) };
}

/** Порядок набора: `sort_order`, при равенстве — по заголовку, затем по id (стабильно). */
export function bySortOrder<T extends { sort_order: number; id: string }>(
  label: (item: T) => string = () => '',
): (a: T, b: T) => number {
  return (a, b) =>
    a.sort_order - b.sort_order ||
    label(a).localeCompare(label(b), 'ru') ||
    a.id.localeCompare(b.id);
}

/** После успешного `PUT …/order`: `sort_order` = индекс, как на сервере. */
export function withIndexOrder<T extends { sort_order: number }>(items: readonly T[]): T[] {
  return items.map((item, index) => ({ ...item, sort_order: index }));
}
