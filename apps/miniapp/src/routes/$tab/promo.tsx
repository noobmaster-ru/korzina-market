import { createFileRoute } from '@tanstack/react-router';
import { validateSortSearch } from '../../navigation/search.ts';
import { PromoPage } from '../../screens/catalog/ProductListPage.tsx';

// «Акции» [9318] со шторкой сортировки [9320] (этап 3.3).
export const Route = createFileRoute('/$tab/promo')({
  validateSearch: validateSortSearch,
  component: PromoPage,
});
