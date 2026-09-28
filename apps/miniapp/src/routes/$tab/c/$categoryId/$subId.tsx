import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../../../screens/PendingScreen.tsx';

// Список товаров [9300] со шторкой сортировки [9320] — этап 3.3.
export const Route = createFileRoute('/$tab/c/$categoryId/$subId')({ component: PendingScreen });
