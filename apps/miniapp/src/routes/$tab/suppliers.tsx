import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../screens/PendingScreen.tsx';

// Поставщики [9314, 9316] — этап 3.5.
export const Route = createFileRoute('/$tab/suppliers')({ component: PendingScreen });
