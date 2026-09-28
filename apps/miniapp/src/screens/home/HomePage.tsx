import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { EmptyState, HotCarousel, ProductCardCompactSkeleton, ProductCardSkeleton } from '@tema/ui';
import { type HomeContent, HomeScreen } from '@tema/ui/screens';
import type { KeyboardEvent, ReactNode } from 'react';
import { hasAccessNow } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { hotProductsQuery, SEARCH_MIN_LENGTH, searchQuery, useApi } from '../../api/catalog.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { useTiles } from '../../catalog/tiles.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { HOME_TEXTS, SEARCH_PLACEHOLDER, STATE_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { LoadMore } from '../../ui/LoadMore.tsx';
import { useSearchText } from '../../ui/use-search-text.ts';

// Главная (PLAN §2.2, этап 3.2): синий хедер со сворачиванием [9325] и поиском на месте [9319],
// дальше по доступу:
// - есть доступ — InfoCard «ВАЖНО!» и плитки [9294];
// - нет доступа — SubscribeCard, «Горячие предложения» и те же плитки, без замка [9326, решение 5];
// - запрос от 2 символов — выдача поиска вместо карточек и плиток, `/home?q=` [9319].

/** Скелетоны на время загрузки: первый ряд сетки / видимая часть карусели. */
const SEARCH_SKELETONS = 4;
const NEXT_PAGE_SKELETONS = 2;
const HOT_SKELETONS = 3;

function skeletons(count: number, render: (key: string) => ReactNode): ReactNode[] {
  return Array.from({ length: count }, (_, index) => render(`skeleton-${index}`));
}

export function HomePage() {
  const screen = useScreen('/home');
  const { tab } = screen;
  const boot = useBootstrap().data;
  const api = useApi();
  const navigate = useNavigate();
  const { selectTab } = useShell();
  const cards = useProductCards(tab);
  const tiles = useTiles(tab, boot?.catalog.tiles ?? []);

  const search = useSearchText(screen.search.q, (q) => {
    void navigate({ to: '/home', search: (prev) => ({ ...prev, q }), replace: true });
  });
  const q = (screen.search.q ?? '').trim();
  const searching = q.length >= SEARCH_MIN_LENGTH;
  const access = boot !== undefined && hasAccessNow(boot.access);

  const hot = useQuery({ ...hotProductsQuery(api), enabled: boot !== undefined && !access });
  const results = useInfiniteQuery({ ...searchQuery(api, q), enabled: searching });

  const openPaywall = () => {
    // Шторка оплаты поверх экрана (§5.1, решение 11); сама шторка — этап 3.8.
    void navigate({ to: '/home', search: (prev) => ({ ...prev, sheet: 'payment' }) });
  };

  let content: HomeContent | undefined;
  if (searching) {
    const items = results.data?.pages.flatMap((page) => page.items) ?? [];
    // Пустая выдача и ошибка — наши заглушки до текстов заказчика (TEXTS.md).
    const state = results.isError
      ? errorText(results.error)
      : results.isSuccess && items.length === 0
        ? STATE_TEXTS.searchEmpty
        : undefined;
    content = {
      mode: 'search',
      results: results.isPending
        ? skeletons(SEARCH_SKELETONS, (key) => <ProductCardSkeleton key={key} />)
        : [
            ...items.map(cards.card),
            ...(results.isFetchingNextPage
              ? skeletons(NEXT_PAGE_SKELETONS, (key) => <ProductCardSkeleton key={key} />)
              : []),
          ],
      footer:
        state === undefined ? (
          <LoadMore
            enabled={results.hasNextPage && !results.isFetchingNextPage}
            loaded={items.length}
            onLoad={() => void results.fetchNextPage()}
          />
        ) : (
          // Скриншота нет [уточнить]: строка — на уровне пустого «Избранного» [9295], cap ≈240
          // (выдача с 166).
          <EmptyState className="mt-70 px-10">{state}</EmptyState>
        ),
    };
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
        search: {
          placeholder: SEARCH_PLACEHOLDER,
          value: search.text,
          onChange: (event) => search.setText(event.target.value),
          enterKeyHint: 'search',
          // «Найти» на клавиатуре — искать сразу и убрать клавиатуру: выдача под ней.
          onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') return;
            search.flush();
            event.currentTarget.blur();
          },
        },
      }}
      content={content}
    />
  );
}
