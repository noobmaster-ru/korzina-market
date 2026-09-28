import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../../../../navigation/search.ts';
import { CategoryPage } from '../../../../screens/catalog/CategoryPage.tsx';

// Категория с подкатегориями [9298, 9299]; поиск на месте — ?q= (§19 п. 38) (этап 3.3).
export const Route = createFileRoute('/$tab/c/$categoryId/')({
  validateSearch: validateQuerySearch,
  component: CategoryPage,
});
