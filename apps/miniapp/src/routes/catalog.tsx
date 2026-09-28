import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../screens/PendingScreen.tsx';

// Каталог [9297] — этап 3.3.
export const Route = createFileRoute('/catalog')({ component: PendingScreen });
