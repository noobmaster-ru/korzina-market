import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { HotCarousel, ProductCardCompactSkeleton } from '@tema/ui';
import { type HomeContent, HomeScreen } from '@tema/ui/screens';
import { useEffect } from 'react';
import { hasAccessNow } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { hotProductsQuery, useApi } from '../../api/catalog.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useSearchField, useSearchResults } from '../../catalog/search.tsx';
import { useTiles } from '../../catalog/tiles.tsx';
import { preloadPaywall } from '../../shell/Paywall.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { HOME_TEXTS } from '../../texts.ts';

// Главная (PLAN §2.2, этап 3.2): синий хедер со сворачиванием [9325] и поиском на месте [9319],
// дальше по доступу:
// - есть доступ — InfoCard «ВАЖНО!» и плитки [9294];
// - нет доступа — SubscribeCard, «Горячие предложения» и те же плитки, без замка [9326, решение 5];
// - запрос от 2 символов — выдача поиска вместо карточек и плиток, `/home?q=` [9319].

/** Скелетоны карусели «Горячих» — её видимая часть. */
const HOT_SKELETONS = 3;

export function HomePage() {
  const screen = useScreen('/home');
  const { tab } = screen;
  const boot = useBootstrap().data;
  const api = useApi();
  const navigate = useNavigate();
  const { selectTab } = useShell();
  const cards = useProductCards(tab);
  const tiles = useTiles(tab, boot?.catalog.tiles ?? []);

  const search = useSearchField(screen.search.q, (q) => {
    void navigate({ to: '/home', search: (prev) => ({ ...prev, q }), replace: true });
  });
  const results = useSearchResults(screen.search.q, cards.card);
  const access = boot !== undefined && hasAccessNow(boot.access);

  const hot = useQuery({ ...hotProductsQuery(api), enabled: boot !== undefined && !access });
  // Без доступа на экране «Оформить подписку»: чанк шторок — заранее, к нажатию он уже готов.
  const noAccess = boot !== undefined && !access;
  useEffect(() => {
    if (noAccess) preloadPaywall();
  }, [noAccess]);

  const openPaywall = () => {
    // Шторка оплаты поверх экрана (§5.1, решение 11) — заменой записи, как все шторки: это
    // состояние экрана, не шаг истории. Сама шторка — этап 3.8.
    void navigate({
      to: '/home',
      search: (prev) => ({ ...prev, sheet: 'payment' }),
      replace: true,
    });
  };

  let content: HomeContent | undefined;
  if (results !== undefined) {
    content = results;
  } else if (boot !== undefined && access) {
    content = {
      mode: 'access',
      info: {
        badge: HOME_TEXTS.info.badge,
        title: HOME_TEXTS.info.title,
        children: HOME_TEXTS.info.text,
      },
      tiles,
    };
  } else if (boot !== undefined) {
    const hotItems = hot.data?.items;
    content = {
      mode: 'no-access',
      subscribe: {
        title: HOME_TEXTS.subscribe.title,
        children: HOME_TEXTS.subscribe.text,
        action: HOME_TEXTS.subscribe.action,
        onSubscribe: openPaywall,
      },
      // Пусто или ошибка — без карточки [уточнить]. Шеврон — [ждём скрин] (этап 6).
      hotOffers:
        hot.isError || hotItems?.length === 0
          ? undefined
          : {
              title: HOME_TEXTS.hotOffers,
              children: (
                <HotCarousel>
                  {hotItems
                    ? hotItems.map(cards.compact)
                    : skeletons(HOT_SKELETONS, (key) => <ProductCardCompactSkeleton key={key} />)}
                </HotCarousel>
              ),
            },
      tiles,
    };
  }

  return (
    <HomeScreen
      ref={screen.scrollRef}
      header={{
        favoritesCount: boot?.favorites.total ?? 0,
        favoritesLabel: HOME_TEXTS.favoritesLabel,
        onFavoritesClick: () => selectTab('favorites'),
        search,
      }}
      content={content}
    />
  );
}
