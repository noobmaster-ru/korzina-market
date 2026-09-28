import { createFileRoute } from '@tanstack/react-router';
import { validateSupplierFilterSearch } from '../../navigation/search.ts';
import { SuppliersPage } from '../../screens/suppliers/SuppliersPage.tsx';

// Поставщики [9314, 9316] с фильтром по категориям — шторка `?sheet=filter` [9315] (этап 3.5).
export const Route = createFileRoute('/$tab/suppliers')({
  validateSearch: validateSupplierFilterSearch,
  component: SuppliersPage,
});
