import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../navigation/search.ts';
import { CatalogPage } from '../screens/catalog/CatalogPage.tsx';

// Каталог [9297, без доступа — 9328]; поиск на месте — ?q= (§19 п. 38) (этап 3.3).
export const Route = createFileRoute('/catalog')({
  validateSearch: validateQuerySearch,
  component: CatalogPage,
});
