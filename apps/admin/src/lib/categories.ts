import type { AdminCategory } from '@tema/contracts';
import { bySortOrder } from './reorder.ts';

// Дерево категорий в 2 уровня (§9): корневые (плитки, фильтр поставщиков [9315]) и
// подкатегории (в них лежат товары). Строится из плоского списка `GET /categories`.

export interface CategoryNode extends AdminCategory {
  readonly children: readonly AdminCategory[];
}

const byOrder = bySortOrder<AdminCategory>((category) => category.title);

/**
 * Корневые по `sort_order`, у каждой — подкатегории по `sort_order`. Подкатегория, чей родитель
 * не пришёл в списке (удалён между запросами), не показывается.
 */
export function buildCategoryTree(categories: readonly AdminCategory[]): CategoryNode[] {
  const children = new Map<string, AdminCategory[]>();
  for (const category of categories) {
    if (category.parent_id !== null) {
      const list = children.get(category.parent_id) ?? [];
      list.push(category);
      children.set(category.parent_id, list);
    }
  }
  return categories
    .filter((category) => category.parent_id === null)
    .sort(byOrder)
    .map((root) => ({ ...root, children: (children.get(root.id) ?? []).sort(byOrder) }));
}

export interface CategoryTreeOption {
  value: string;
  title: string;
  selectable?: boolean;
  disabled?: boolean;
  children?: CategoryTreeOption[];
}

function label(category: AdminCategory): string {
  return category.is_active ? category.title : `${category.title} (выключена)`;
}

/**
 * `treeData` для TreeSelect. `leafOnly` — выбрать можно только подкатегорию (товар лежит только
 * в подкатегории, §9); корневые остаются группами.
 */
export function categoryTreeOptions(
  tree: readonly CategoryNode[],
  options: { leafOnly?: boolean } = {},
): CategoryTreeOption[] {
  return tree.map((root) => ({
    value: root.id,
    title: label(root),
    selectable: !options.leafOnly,
    children: root.children.map((child) => ({ value: child.id, title: label(child) })),
  }));
}

/** Корневые — для мультивыбора категорий поставщика [9315] и родителя подкатегории. */
export function rootCategoryOptions(
  tree: readonly CategoryNode[],
): { value: string; label: string }[] {
  return tree.map((root) => ({ value: root.id, label: label(root) }));
}

/**
 * Что мешает удалить категорию — те же проверки, что у `deleteCategory` в CatalogWriter
 * (иначе 409): товары, подкатегории и плитки, которые ведут на категорию.
 */
export function categoryDeleteBlockers(
  category: Pick<AdminCategory, 'product_count'>,
  childCount: number,
  tileCount: number,
): string[] {
  const blockers: string[] = [];
  if (category.product_count > 0) blockers.push(`товары (${category.product_count})`);
  if (childCount > 0) blockers.push(`подкатегории (${childCount})`);
  if (tileCount > 0) blockers.push(`плитки, которые ведут сюда (${tileCount})`);
  return blockers;
}
