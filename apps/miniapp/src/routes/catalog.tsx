import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../navigation/search.ts';
import { CatalogPage } from '../screens/catalog/CatalogPage.tsx';

// Первая вкладка: меню WB (PLAN §6.5.11), прежний поиск на месте — ?q= (§19 п. 38).
export const Route = createFileRoute('/catalog')({
  validateSearch: validateQuerySearch,
  component: CatalogPage,
});
