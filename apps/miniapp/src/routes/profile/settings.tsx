import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '../../screens/profile/SettingsPage.tsx';

// «Настройки» [9305, 9327] — только в профиле: статус подписки и «Отменить подписку» с
// подтверждением `?sheet=cancel` (этап 5.6).
export const Route = createFileRoute('/profile/settings')({ component: SettingsPage });
