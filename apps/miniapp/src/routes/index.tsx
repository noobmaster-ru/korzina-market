import { createFileRoute, redirect } from '@tanstack/react-router';

// Telegram открывает корень (с ?v=<build> и launch params во фрагменте, §5.2) — ведём на главную.
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: '/home', replace: true });
  },
});
