import { useNavigate } from '@tanstack/react-router';
import type { ProductCardDto } from '@tema/contracts';
import { ProductCard, ProductCardCompact } from '@tema/ui';
import { type MouseEvent, type ReactNode, useCallback } from 'react';
import { useBootstrap } from '../api/bootstrap.ts';
import { useProductFavorites } from '../favorites/product-favorites.ts';
import { formatPrice } from '../format.ts';
import type { Tab } from '../navigation/tabs.ts';
import { PRODUCT_TEXTS } from '../texts.ts';
import { Picture, photoUrl } from '../ui/Picture.tsx';

// Карточки товаров из DTO (@tema/contracts `productCardSchema`) — одни на все списки: поиск,
// «Горячие предложения», подкатегория, «Акции», избранное, страница поставщика.

/** Цена в валюте пользователя (RUB/KZT, §8.5) по курсу из bootstrap. */
export function usePrice(): (kopecks: number) => string {
  const boot = useBootstrap().data;
  const currency = boot?.user.currency ?? 'RUB';
  const fx = boot?.fx ?? null;
  return useCallback((kopecks: number) => formatPrice(kopecks, currency, fx), [currency, fx]);
}

/** Страница товара в стеке таба (§5.1): `/$tab/p/$productId`. */
export function productHref(tab: Tab, id: string): string {
  return `/${tab}/p/${encodeURIComponent(id)}`;
}

export interface ProductCards {
  /** Карточка сетки [9300, 9318, 9319, 9321]: карусель фото, цена, старая цена, скидка, Hot. */
  card: (item: ProductCardDto) => ReactNode;
  /** Карточка карусели «Горячие предложения» [9326]: одно фото пресета `hot`. */
  compact: (item: ProductCardDto) => ReactNode;
}

export function useProductCards(tab: Tab): ProductCards {
  const navigate = useNavigate();
  const price = usePrice();
  const favorites = useProductFavorites();

  // Ссылка остаётся ссылкой (href — для «открыть» и доступности), переход — через роутер.
  const open = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void navigate({ to: '/$tab/p/$productId', params: { tab, productId: id } });
  };

  return {
    card: (item) => (
      <ProductCard
        key={item.id}
        photos={item.images.map((image) => photoUrl(image))}
        name={item.title}
        price={price(item.price)}
        // Старая цена и скидка — везде, где есть `old_price` (§19 п. 32) [ждём скрин].
        oldPrice={item.old_price === null ? undefined : price(item.old_price)}
        discount={item.discount_percent ? item.discount_percent : undefined}
        hot={item.is_hot ? PRODUCT_TEXTS.hot : undefined}
        favorite={favorites.isFavorite(item.id)}
        favoriteLabel={PRODUCT_TEXTS.favorite}
        onToggleFavorite={() => favorites.toggle(item.id)}
        href={productHref(tab, item.id)}
        onOpen={open(item.id)}
      />
    ),
    compact: (item) => {
      const image = item.images[0];
      return (
        <ProductCardCompact
          key={item.id}
          image={image ? <Picture sources={image} /> : undefined}
          price={price(item.price)}
          name={item.title}
          hot={item.is_hot ? PRODUCT_TEXTS.hot : undefined}
          favorite={favorites.isFavorite(item.id)}
          favoriteLabel={PRODUCT_TEXTS.favorite}
          onToggleFavorite={() => favorites.toggle(item.id)}
          href={productHref(tab, item.id)}
          onOpen={open(item.id)}
        />
      );
    },
  };
}
