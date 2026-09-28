import type { CategoryNodeDto, CategoryResponse } from '@tema/contracts';

// Дерево категорий из bootstrap (§6.1 п. 2): корневые и их подкатегории, без картинок. По нему
// экран категории показывает заголовок и строки сразу, картинки приходят с `/v1/categories/:id`.

/** Категория по id: корневая или подкатегория. */
export function findCategory(
  tree: readonly CategoryNodeDto[],
  id: string,
): { title: string; parentId: string | null; children: CategoryNodeDto['children'] } | undefined {
  for (const root of tree) {
    if (root.id === id) return { title: root.title, parentId: null, children: root.children };
    const child = root.children.find((node) => node.id === id);
    if (child) return { title: child.title, parentId: root.id, children: [] };
  }
  return undefined;
}

/**
 * Ответ экрана категории из дерева — пока идёт запрос: те же строки, картинок ещё нет (у строки
 * без картинки та же заливка `placeholder`, что под незагруженной картинкой, — строки не прыгают).
 */
export function categoryFromTree(
  tree: readonly CategoryNodeDto[],
  id: string,
): CategoryResponse | undefined {
  const node = findCategory(tree, id);
  if (!node) return undefined;
  return {
    id,
    title: node.title,
    parent_id: node.parentId,
    children: node.children.map((child) => ({ ...child, image: null })),
  };
}
