import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../../screens/PendingScreen.tsx';

// Товар [9301, 9302] — этап 3.4.
export const Route = createFileRoute('/$tab/p/$productId')({ component: PendingScreen });
