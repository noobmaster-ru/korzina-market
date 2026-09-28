import { createFileRoute } from '@tanstack/react-router';
import { validateSortSearch } from '../../../../navigation/search.ts';
import { CategoryProductsPage } from '../../../../screens/catalog/ProductListPage.tsx';

// Список товаров [9300] со шторкой сортировки [9320]; «Все товары» — $subId = $categoryId
// (этап 3.3).
export const Route = createFileRoute('/$tab/c/$categoryId/$subId')({
  validateSearch: validateSortSearch,
  component: CategoryProductsPage,
});
