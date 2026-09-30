import { createFileRoute } from '@tanstack/react-router';
import { validateSortSearch } from '../../navigation/search.ts';
import { HotPage } from '../../screens/catalog/ProductListPage.tsx';

// «Горячие предложения» [9455] со шторкой сортировки [9320] (этап 6.5): шеврон блока «ТОП
// товары недели» на главной [9451].
export const Route = createFileRoute('/$tab/hot')({
  validateSearch: validateSortSearch,
  component: HotPage,
});
