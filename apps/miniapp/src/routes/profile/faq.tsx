import { createFileRoute } from '@tanstack/react-router';
import { FaqPage } from '../../screens/profile/FaqPage.tsx';

// FAQ приложения [9306–9313] — только в профиле (этап 3.7).
export const Route = createFileRoute('/profile/faq')({ component: FaqPage });
