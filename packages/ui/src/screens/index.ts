// Экранные шаблоны для приложения (`@tema/ui/screens`): каркас TabScreen и шаблоны экранов
// (раздел «Экраны» README). Хелперы историй (ScreenStory, screen-visual) и образец
// favorites-empty (его заменяет FavoritesScreen) сюда не входят.
export { TAB_SCREEN_ATTR, TabScreen, type TabScreenProps } from './_layout/index.ts';
export { CatalogScreen, type CatalogScreenProps } from './catalog/CatalogScreen.tsx';
export { CategoryScreen, type CategoryScreenProps } from './catalog/CategoryScreen.tsx';
export {
  FavoritesScreen,
  type FavoritesScreenProps,
  type FavoritesTab,
} from './favorites/FavoritesScreen.tsx';
export {
  type HomeAccessContent,
  type HomeContent,
  type HomeNoAccessContent,
  HomeScreen,
  type HomeScreenProps,
  type HomeSearchContent,
} from './home/HomeScreen.tsx';
