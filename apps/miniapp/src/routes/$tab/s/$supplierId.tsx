import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../../screens/PendingScreen.tsx';

// Страница поставщика [9317] — этап 3.5.
export const Route = createFileRoute('/$tab/s/$supplierId')({ component: PendingScreen });
