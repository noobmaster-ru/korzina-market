import { createFileRoute } from '@tanstack/react-router';
import { ProfilePage } from '../../screens/profile/ProfilePage.tsx';

// Профиль [9296]: пользователь, валюта RUB / KZT и курс, «Настройки» и «FAQ» (этап 3.7).
export const Route = createFileRoute('/profile/')({ component: ProfilePage });
