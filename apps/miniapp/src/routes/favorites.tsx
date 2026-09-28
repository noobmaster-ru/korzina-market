import { createFileRoute } from '@tanstack/react-router';
import { validateFavoritesSearch } from '../navigation/search.ts';
import { FavoritesPage } from '../screens/favorites/FavoritesPage.tsx';

// Избранное [9295, 9321, 9322]: таб `?kind=suppliers`, «Найти в избранном» `?q=`, порядок товаров
// `?sort=` со шторкой `?sheet=sort` [9320] (этап 3.6).
export const Route = createFileRoute('/favorites')({
  validateSearch: validateFavoritesSearch,
  component: FavoritesPage,
});
