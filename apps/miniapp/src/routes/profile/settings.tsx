import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../screens/PendingScreen.tsx';

// «Настройки» [9305, 9327] — только в профиле; экран — этап 5.6.
export const Route = createFileRoute('/profile/settings')({ component: PendingScreen });
