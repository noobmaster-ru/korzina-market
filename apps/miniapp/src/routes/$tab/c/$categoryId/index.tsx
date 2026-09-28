import { createFileRoute } from '@tanstack/react-router';
import { PendingScreen } from '../../../../screens/PendingScreen.tsx';

// Категория с подкатегориями [9298, 9299] — этап 3.3.
export const Route = createFileRoute('/$tab/c/$categoryId/')({ component: PendingScreen });
