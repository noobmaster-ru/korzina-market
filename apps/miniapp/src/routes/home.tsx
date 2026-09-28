import { createFileRoute } from '@tanstack/react-router';
import { validateQuerySearch } from '../navigation/search.ts';
import { HomePage } from '../screens/home/HomePage.tsx';

// Главная [9294, 9326]; поиск на месте — ?q= [9319] (этап 3.2).
export const Route = createFileRoute('/home')({
  validateSearch: validateQuerySearch,
  component: HomePage,
});
