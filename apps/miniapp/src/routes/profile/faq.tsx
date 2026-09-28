import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../screens/PendingScreen.tsx';

// FAQ [9306–9313] — только в профиле; экран — этап 3.7.
export const Route = createFileRoute('/profile/faq')({ component: PendingScreen });
