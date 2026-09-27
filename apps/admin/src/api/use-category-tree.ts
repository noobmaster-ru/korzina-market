import { useList } from '@refinedev/core';
import type { AdminCategory } from '@tema/contracts';
import { useMemo } from 'react';
import { buildCategoryTree } from '../lib/categories.ts';

/** Все категории одним списком (страницами по 100): для дерева и выпадающих списков. */
export function useCategoryTree() {
  const { result, query } = useList<AdminCategory>({
    resource: 'categories',
    pagination: { mode: 'off' },
    sorters: [{ field: 'sort_order', order: 'asc' }],
  });
  const tree = useMemo(() => buildCategoryTree(result.data), [result.data]);
  return { tree, isLoading: query.isLoading };
}
