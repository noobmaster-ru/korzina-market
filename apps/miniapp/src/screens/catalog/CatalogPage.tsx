import { useNavigate } from '@tanstack/react-router';
import { CategoryTileSkeleton } from '@tema/ui';
import { type CatalogContent, CatalogScreen } from '@tema/ui/screens';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useSearchField, useSearchResults } from '../../catalog/search.tsx';
import { useTiles } from '../../catalog/tiles.tsx';
import { useScreen } from '../../shell/screen-context.tsx';

// Каталог (PLAN §2.2, этап 3.3): поиск и плитки разделов [9297] — тот же набор и порядок, что на
// главной (§6.2 `/v1/tiles`, из bootstrap). Без доступа экран тот же: замка и размытия конкурента
// нет [9328, решение 5]. Поиск на месте — `/catalog?q=` (§19 п. 38).

/** Скелетоны плиток, пока нет данных старта: четыре ряда по три — экран целиком. */
const TILE_SKELETONS = 12;

export function CatalogPage() {
  const screen = useScreen('/catalog');
  const { tab } = screen;
  const boot = useBootstrap().data;
  const navigate = useNavigate();
  const cards = useProductCards(tab);
  const tiles = useTiles(tab, boot?.catalog.tiles ?? []);

  const search = useSearchField(screen.search.q, (q) => {
    void navigate({ to: '/catalog', search: (prev) => ({ ...prev, q }), replace: true });
  });
  const results = useSearchResults(screen.search.q, cards.card);

  const content: CatalogContent =
    results ??
    (boot === undefined
      ? {
          mode: 'tiles',
          tiles: skeletons(TILE_SKELETONS, (key) => <CategoryTileSkeleton key={key} />),
          busy: true,
        }
      : { mode: 'tiles', tiles });

  return <CatalogScreen ref={screen.scrollRef} search={search} content={content} />;
}
