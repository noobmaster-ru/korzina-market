// «Каталог» [9297; без доступа — 9328] (PLAN §2.2, §5.1, §12.5): этап 2, шаг 3.
// Состав: SearchField → сетка плиток разделов CategoryGrid (catalog). Шаблон презентационный:
// плитки, тексты (TEXTS.md: «Поиск», «Плитки») и колбэки — пропсами; роутера, запросов и стора
// нет — их подставит приложение (этап 3.3). BottomNav — в корневом лэйауте.
// Без доступа экран тот же: сетка видна, замок и размытие конкурента (9328) не переносим
// [решение 5, PLAN §1; TEXTS.md, конфликт #5].
import type { ReactNode } from 'react';
import { CategoryGrid } from '../../cards/CategoryTile.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface CatalogScreenProps extends Omit<TabScreenProps, 'children'> {
  /** Поле поиска: плейсхолдер «Поиск», значение и обработчики — от приложения. */
  search: SearchFieldProps;
  /** Плитки разделов: CategoryTile (или CategoryTileSkeleton при загрузке). */
  tiles: ReactNode;
  /** `aria-busy` сетки на время загрузки плиток. */
  busy?: boolean;
}

export function CatalogScreen({ search, tiles, busy, ...props }: CatalogScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Поле 12–378 × 16–68,33 (§12.5, замер 9297: поля 12). */}
      <SearchField {...search} className="mx-12 mt-16" />
      {/* Сетка с 88,33: 20 под полем (68,33 → 88,33); поля 18 — у CategoryGrid (catalog). */}
      <CategoryGrid variant="catalog" aria-busy={busy || undefined} className="mt-20">
        {tiles}
      </CategoryGrid>
    </TabScreen>
  );
}
