import { createFileRoute } from '@tanstack/react-router';
import { SupplierPage } from '../../../screens/suppliers/SupplierPage.tsx';

// Страница поставщика [9317] со шторкой контактов [9303] (этап 3.5).
export const Route = createFileRoute('/$tab/s/$supplierId')({ component: SupplierPage });
