import { useNavigate } from '@tanstack/react-router';
import type { TileDto } from '@tema/contracts';
import { CategoryTile } from '@tema/ui';
import type { ReactNode } from 'react';
import type { Tab } from '../navigation/tabs.ts';
import { Picture } from '../ui/Picture.tsx';
import { CategoryIcon } from './category-icons.tsx';

// Плитки разделов главной из bootstrap (§6.1 п. 2). Первая вкладка теперь содержит меню WB
// (PLAN §6.5.11). Без доступа — те же плитки, без замка и размытия [решение 5].

/** Картинки первых двух рядов видны сразу: `eager` + `fetchpriority=high` (§5.3: «первые 4–6»). */
const FIRST_SCREEN_TILES = 6;

/** Плитки таба: переход — в стек этого же таба (§5.1). */
export function useTiles(tab: Tab, tiles: readonly TileDto[]): ReactNode {
  const navigate = useNavigate();

  const open = (target: TileDto['target']) => {
    switch (target.type) {
      case 'category':
        return navigate({
          to: '/$tab/c/$categoryId',
          params: { tab, categoryId: target.category_id },
        });
      case 'promo':
        return navigate({ to: '/$tab/promo', params: { tab } });
      case 'suppliers':
        return navigate({ to: '/$tab/suppliers', params: { tab } });
    }
  };

  return tiles.map((tile, index) => (
    <CategoryTile
      key={tile.id}
      image={
        tile.image ? (
          <Picture sources={tile.image} priority={index < FIRST_SCREEN_TILES} />
        ) : (
          <CategoryIcon title={tile.title} tile priority={index < FIRST_SCREEN_TILES} />
        )
      }
      onClick={() => void open(tile.target)}
    >
      {tile.title}
    </CategoryTile>
  ));
}
