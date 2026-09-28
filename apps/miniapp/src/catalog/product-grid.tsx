import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import type { ProductCardDto, ProductPage } from '@tema/contracts';
import { EmptyState, ProductCardSkeleton } from '@tema/ui';
import type { SearchContent } from '@tema/ui/screens';
import type { ReactNode } from 'react';
import { errorText } from '../ui/error-text.ts';
import { LoadMore } from '../ui/LoadMore.tsx';

// Сетка товаров из страниц списка (keyset по 30, §6.2): выдача поиска, подкатегория, «Акции».
// Одно поведение на все сетки: скелетоны первой страницы, подгрузка при прокрутке, пустой
// список и ошибки — нашими заглушками (TEXTS.md).

/** Скелетоны: первый ряд сетки, пока идёт первая страница, и ряд под списком при подгрузке. */
const FIRST_PAGE_SKELETONS = 4;
const NEXT_PAGE_SKELETONS = 2;

export function skeletons(count: number, render: (key: string) => ReactNode): ReactNode[] {
  return Array.from({ length: count }, (_, index) => render(`skeleton-${index}`));
}

/** Содержимое сетки для шаблонов `@tema/ui/screens` (поля `SearchContent` без режима). */
export type ProductGridContent = Omit<SearchContent, 'mode'>;

export interface ProductGridTexts {
  /** Список загрузился пустым. */
  empty: string;
  /** 404 списка: того, что открыто по ссылке, уже нет. */
  notFound?: string;
}

/**
 * Карточки или состояние списка. Ошибка первой страницы и пустой список — текст вместо сетки;
 * ошибка следующей страницы — строка под уже загруженными карточками (подгрузка останавливается:
 * датчик снова сработал бы сразу же и повторял запрос без конца). `visible` — какие из
 * загруженных карточек показать (избранное прячет снятые с него товары).
 */
export function productGridContent(
  query: UseInfiniteQueryResult<InfiniteData<ProductPage>>,
  card: (item: ProductCardDto, index: number) => ReactNode,
  texts: ProductGridTexts,
  visible?: (item: ProductCardDto) => boolean,
): ProductGridContent {
  if (query.isPending) {
    return {
      results: skeletons(FIRST_PAGE_SKELETONS, (key) => <ProductCardSkeleton key={key} />),
      busy: true,
    };
  }
  const loaded = query.data?.pages.flatMap((page) => page.items) ?? [];
  const items = visible ? loaded.filter(visible) : loaded;
  if (items.length === 0) {
    return {
      results: null,
      stateText: query.isError ? errorText(query.error, texts.notFound) : texts.empty,
    };
  }
  return {
    results: [
      ...items.map(card),
      ...(query.isFetchingNextPage
        ? skeletons(NEXT_PAGE_SKELETONS, (key) => <ProductCardSkeleton key={key} />)
        : []),
    ],
    footer: query.isFetchNextPageError ? (
      // Скриншота нет [уточнить]: строка под сеткой, стиль — пустого «Избранного» [9295].
      <EmptyState className="mt-24 px-10">{errorText(query.error)}</EmptyState>
    ) : (
      <LoadMore
        // Пока виден прежний список (`keepPreviousData` при смене запроса), его курсор новому
        // запросу не годится.
        enabled={query.hasNextPage && !query.isFetchingNextPage && !query.isPlaceholderData}
        loaded={loaded.length}
        onLoad={() => void query.fetchNextPage()}
      />
    ),
  };
}
