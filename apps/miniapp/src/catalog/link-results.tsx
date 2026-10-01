import { useInfiniteQuery } from '@tanstack/react-query';
import type { LinkSearchResult } from '@tema/contracts';
import { EmptyState, ProductCardSkeleton, ProductGrid } from '@tema/ui';
import { useEffect } from 'react';
import { useApi } from '../api/catalog.ts';
import { ApiError } from '../api/client.ts';
import { LINK_SEARCH_TEXTS } from '../texts.ts';
import { LoadMore } from '../ui/LoadMore.tsx';
import type { ProductCards } from './product-cards.tsx';
export default function LinkResults({
  id,
  card,
  onSource,
  onRetry,
}: {
  id: string;
  card: ProductCards['card'];
  onSource: (id: string, url: string) => void;
  onRetry: () => void;
}) {
  const api = useApi();
  const result = useInfiniteQuery({
    queryKey: ['marketplace-search', id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.request<LinkSearchResult>(
        `/api/v1/search/by-link/${id}${pageParam ? `?cursor=${pageParam}` : ''}`,
        { signal },
      ),
    getNextPageParam: (page) =>
      page.status === 'ready' ? (page.next_cursor ?? undefined) : undefined,
    refetchInterval: (query) => (query.state.data?.pages[0]?.status === 'pending' ? 2000 : false),
    retry: false,
    staleTime: 0,
  });
  const first = result.data?.pages[0];
  useEffect(() => {
    if (first?.status === 'ready') onSource(id, first.source.canonical_url);
    else if (first?.canonical_url) onSource(id, first.canonical_url);
  }, [first, id, onSource]);
  const error = result.error instanceof ApiError ? result.error.linkCode : undefined;
  const failure = first?.status === 'failed' ? first.code : error;
  if (
    first?.status === 'failed' ||
    error === 'catalog_changed' ||
    (result.isError && first?.status !== 'ready')
  )
    return (
      <EmptyState className="mt-28 px-12">
        <span>{LINK_SEARCH_TEXTS.errors[failure ?? 'source_unavailable']}</span>
        <button type="button" className="block mx-auto mt-12 underline" onClick={onRetry}>
          {LINK_SEARCH_TEXTS.retry}
        </button>
      </EmptyState>
    );
  if (!first || first.status === 'pending')
    return (
      <EmptyState className="mt-28 px-12" role="status">
        {first?.status === 'pending' && first.phase === 'matching'
          ? LINK_SEARCH_TEXTS.matching
          : LINK_SEARCH_TEXTS.fetching}
      </EmptyState>
    );
  if (first.status !== 'ready') return null;
  const items =
    result.data?.pages.flatMap((page) => (page.status === 'ready' ? page.items : [])) ?? [];
  return (
    <>
      <div className="mx-12 mt-20 type-body text-text-subtle" role="status">
        <p>{LINK_SEARCH_TEXTS.sources[first.source.marketplace]}</p>
        <p className="mt-12">{first.source.title}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState className="mt-28 px-12">{LINK_SEARCH_TEXTS.empty}</EmptyState>
      ) : (
        <ProductGrid gutter={12} className="mt-20">
          {items.map(card)}
          {result.isFetchingNextPage && (
            <>
              <ProductCardSkeleton />
              <ProductCardSkeleton />
            </>
          )}
        </ProductGrid>
      )}
      {result.isError ? (
        <EmptyState className="mt-12 px-12">
          <button type="button" onClick={() => void result.refetch()}>
            {LINK_SEARCH_TEXTS.retry}
          </button>
        </EmptyState>
      ) : (
        <LoadMore
          enabled={result.hasNextPage && !result.isFetchingNextPage}
          loaded={items.length}
          onLoad={() => void result.fetchNextPage()}
        />
      )}
    </>
  );
}
