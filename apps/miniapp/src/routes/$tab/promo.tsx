import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../screens/PendingScreen.tsx';

// «Акции» [9318] — этап 3.3.
export const Route = createFileRoute('/$tab/promo')({ component: PendingScreen });
