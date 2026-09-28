import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../screens/PendingScreen.tsx';

// Избранное [9295, 9321, 9322] — этап 3.6.
export const Route = createFileRoute('/favorites')({ component: PendingScreen });
