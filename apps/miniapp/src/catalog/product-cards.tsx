import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { ProductCardDto } from '@tema/contracts';
import { ProductCard, ProductCardCompact } from '@tema/ui';
import { type MouseEvent, type ReactNode, useCallback } from 'react';
import { useBootstrap } from '../api/bootstrap.ts';
import { productQuery, useApi } from '../api/catalog.ts';
import { useProductFavorites } from '../favorites/favorites.ts';
import { formatPrice } from '../format.ts';
import type { Tab } from '../navigation/tabs.ts';
import { PRODUCT_TEXTS } from '../texts.ts';
import { Picture, photoSources } from '../ui/Picture.tsx';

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

/** Карточки первого экрана: первое фото сразу и с высоким приоритетом (§5.3: «первые 4–6»). */
const FIRST_SCREEN_CARDS = 4;

export interface ProductCards {
  /**
   * Карточка сетки [9300, 9318, 9319, 9321]: карусель фото, цена, Hot; в «Акциях» — ещё старая
   * цена и скидка. `index` — место в сетке (`items.map(card)`): первые карточки грузят фото
   * с приоритетом.
   */
  card: (item: ProductCardDto, index?: number) => ReactNode;
  /**
   * Карточка карусели «ТОП товары недели» [9451]: одно фото пресета `hot`, без бейджа Hot — в
   * блоке все товары Hot (решение заказчика 30.09.2026).
   */
  compact: (item: ProductCardDto) => ReactNode;
}

export interface ProductCardsOptions {
  /**
   * Точки на фото: `sm` — сетки [9300, 9317, 9321]; `xs` — «Акции» [9318] (§12.6). От чего вид
   * зависит у конкурента, по скриншотам не понять [уточнить].
   */
  dots?: 'sm' | 'xs';
  /**
   * Старая цена и бейдж скидки — только в «Акциях» [9318]: в остальных списках у конкурента скидок
   * нет (решение заказчика 30.09.2026, §19 п. 32), там — только текущая цена.
   */
  discounts?: boolean;
  /** Нажатие на сердце карточки — до переключения избранного (экран «Избранное»). */
  onFavoriteToggle?: (id: string) => void;
}

export function useProductCards(
  tab: Tab,
  { dots, discounts = false, onFavoriteToggle }: ProductCardsOptions = {},
): ProductCards {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const api = useApi();
  const price = usePrice();
  const favorites = useProductFavorites();

  const toggle = (id: string) => () => {
    onFavoriteToggle?.(id);
    favorites.toggle(id);
  };

  // Ссылка остаётся ссылкой (href — для «открыть» и доступности), переход — через роутер.
  const open = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void navigate({ to: '/$tab/p/$productId', params: { tab, productId: id } });
  };
  // Намерение открыть товар — касание карточки: чанк экрана и данные товара грузятся, пока палец
  // ещё на экране (§5.3 «предзагрузка по intent (pointerdown)»).
  const prefetch = (id: string) => () => {
    void router.preloadRoute({ to: '/$tab/p/$productId', params: { tab, productId: id } });
    void queryClient.prefetchQuery(productQuery(api, id));
  };

  return {
    card: (item, index) => (
      <ProductCard
        key={item.id}
        photos={item.images.map(photoSources)}
        priority={index !== undefined && index < FIRST_SCREEN_CARDS}
        dots={dots}
        name={item.title}
        price={price(item.price)}
        oldPrice={discounts && item.old_price !== null ? price(item.old_price) : undefined}
        discount={discounts && item.discount_percent ? item.discount_percent : undefined}
        hot={item.is_hot ? PRODUCT_TEXTS.hot : undefined}
        favorite={favorites.isFavorite(item.id)}
        favoriteLabel={PRODUCT_TEXTS.favorite}
        onToggleFavorite={toggle(item.id)}
        href={productHref(tab, item.id)}
        onOpen={open(item.id)}
        onPointerDown={prefetch(item.id)}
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
          favorite={favorites.isFavorite(item.id)}
          favoriteLabel={PRODUCT_TEXTS.favorite}
          onToggleFavorite={toggle(item.id)}
          href={productHref(tab, item.id)}
          onOpen={open(item.id)}
          onPointerDown={prefetch(item.id)}
        />
      );
    },
  };
}
