import { createFileRoute } from '@tanstack/react-router';
import { ProductPage } from '../../../screens/product/ProductPage.tsx';

// Товар [9301, 9302] со шторкой контактов [9303] (этап 3.4).
export const Route = createFileRoute('/$tab/p/$productId')({ component: ProductPage });
