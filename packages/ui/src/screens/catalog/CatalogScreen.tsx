// «Каталог» [9297; без доступа — 9328] (PLAN §2.2, §5.1, §12.5): этап 2, шаг 3; поиск на месте —
// этап 3.3. Состав: SearchField → сетка плиток разделов CategoryGrid (catalog) или выдача поиска.
// Шаблон презентационный: плитки, тексты (TEXTS.md: «Поиск», «Плитки») и колбэки — пропсами;
// роутера, запросов и стора нет — их подставляет приложение. BottomNav — в корневом лэйауте.
// Без доступа экран тот же: сетка видна, замок и размытие конкурента (9328) не переносим
// [решение 5, PLAN §1; TEXTS.md, конфликт #5].
import type { ReactNode } from 'react';
import { CategoryGrid } from '../../cards/CategoryTile.tsx';
import { SearchField, type SearchFieldProps } from '../../controls/SearchField.tsx';
import { ProductResults, type SearchContent } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Плитки разделов [9297]. */
export interface CatalogTilesContent {
  mode: 'tiles';
  /** CategoryTile (или CategoryTileSkeleton при загрузке). */
  tiles: ReactNode;
  /** `aria-busy` сетки на время загрузки плиток. */
  busy?: boolean;
}

export type CatalogContent = CatalogTilesContent | SearchContent;

// `content` — ещё и HTML-атрибут `<div content>` (строка): свой проп его заменяет.
export interface CatalogScreenProps extends Omit<TabScreenProps, 'children' | 'content'> {
  /** Поле поиска: плейсхолдер «Поиск», значение и обработчики — от приложения. */
  search: SearchFieldProps;
  /**
   * Плитки или выдача поиска на месте (`/catalog?q=`, §19 п. 38). Пустая выдача — [9461];
   * выдачи с товарами в каталоге на скриншотах нет: сетка — как у выдачи главной [9319, 9459]
   * (поля 12), там же, где начинаются плитки.
   */
  content: CatalogContent;
}

export function CatalogScreen({ search, content, ...props }: CatalogScreenProps) {
  return (
    <TabScreen {...props}>
      {/* Поле 12–378 × 16–68,33 (§12.5, замер 9297: поля 12). */}
      <SearchField {...search} className="mx-12 mt-16" />
      {content.mode === 'tiles' ? (
        // Сетка с 88,33: 20 под полем (68,33 → 88,33); поля 18 — у CategoryGrid (catalog).
        <CategoryGrid variant="catalog" aria-busy={content.busy || undefined} className="mt-20">
          {content.tiles}
        </CategoryGrid>
      ) : (
        // Выдача — с того же места, что плитки (88,33). Текст состояния «Товары не найдены»
        // [9461]: cap 198 — строка с 194, 125,67 под полем.
        <ProductResults
          gutter={12}
          content={content.content}
          footer={content.footer}
          stateText={content.stateText}
          busy={content.busy}
          className="mt-20"
          stateClassName="mt-[125.67px]"
        >
          {content.results}
        </ProductResults>
      )}
    </TabScreen>
  );
}
