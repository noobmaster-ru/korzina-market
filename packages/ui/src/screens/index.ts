// Экранные шаблоны для приложения (`@tema/ui/screens`): каркас TabScreen и шаблоны экранов
// (раздел «Экраны» README). Хелперы историй (ScreenStory, screen-visual) и образец
// favorites-empty (его заменяет FavoritesScreen) сюда не входят.
export { TAB_SCREEN_ATTR, TabScreen, type TabScreenProps } from './_layout/index.ts';
export type { SearchContent } from './_layout/ProductResults.tsx';
export {
  type CatalogContent,
  CatalogScreen,
  type CatalogScreenProps,
  type CatalogTilesContent,
} from './catalog/CatalogScreen.tsx';
export {
  type CategoryContent,
  type CategoryListContent,
  CategoryScreen,
  type CategoryScreenProps,
} from './catalog/CategoryScreen.tsx';
export { ProductListScreen, type ProductListScreenProps } from './catalog/ProductListScreen.tsx';
export {
  FavoritesScreen,
  type FavoritesScreenProps,
  type FavoritesTab,
} from './favorites/FavoritesScreen.tsx';
export {
  type HomeAccessContent,
  type HomeBlocks,
  type HomeContent,
  type HomeNoAccessContent,
  HomeScreen,
  type HomeScreenProps,
  type HomeSearchContent,
} from './home/HomeScreen.tsx';
export { ProductScreen, type ProductScreenProps } from './product/ProductScreen.tsx';
export { FaqScreen, type FaqScreenProps } from './profile/FaqScreen.tsx';
export {
  type ProfileRow,
  ProfileScreen,
  type ProfileScreenProps,
} from './profile/ProfileScreen.tsx';
export {
  type SettingsRow,
  type SettingsRowIcon,
  SettingsScreen,
  type SettingsScreenProps,
  type SettingsSubscription,
} from './profile/SettingsScreen.tsx';
export {
  type SupplierHeader,
  SupplierScreen,
  type SupplierScreenProps,
} from './suppliers/SupplierScreen.tsx';
export { SuppliersScreen, type SuppliersScreenProps } from './suppliers/SuppliersScreen.tsx';
