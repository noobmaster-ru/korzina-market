import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BasketSearchResult } from '@tema/contracts';
import { EmptyState, ProductGrid } from '@tema/ui';
import { useBootstrap } from '../api/bootstrap.ts';
import { useApi } from '../api/catalog.ts';
import { ApiError } from '../api/client.ts';
import { openLink } from '../platform/index.ts';
import { LINK_SEARCH_TEXTS, BASKET_SEARCH_TEXTS as texts } from '../texts.ts';
import { type ProductCards, usePrice } from './product-cards.tsx';

// PLAN §6.5.10: отдельный ленивый экран. Приватные данные/выбор — только в памяти Query.
export default function BasketResults({
  id,
  card,
  compact,
  onRetry,
}: {
  id: string;
  card: ProductCards['card'];
  compact: ProductCards['compact'];
  onRetry: (() => void) | undefined;
}) {
  const api = useApi(),
    queryClient = useQueryClient(),
    price = usePrice();
  const owner = useBootstrap().data?.user.id;
  const result = useQuery({
    queryKey: ['marketplace-basket', owner, id],
    queryFn: ({ signal }) =>
      api.request<BasketSearchResult>(`/api/v1/search/by-basket/${id}`, { signal }),
    enabled: !!owner,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 2000 : false),
    retry: false,
    staleTime: 0,
    gcTime: 900000,
  });
  const choiceKey = ['marketplace-basket-choice', owner, id];
  const choices = useQuery({
    queryKey: choiceKey,
    queryFn: async () => ({}) as Record<string, string>,
    enabled: false,
    initialData: {} as Record<string, string>,
    gcTime: 900000,
  });
  const data = result.data;
  const failure =
    data?.status === 'failed'
      ? data.code
      : result.error instanceof ApiError
        ? result.error.basketCode
        : undefined;
  if (failure || result.isError)
    return (
      <EmptyState className="mt-28 px-12">
        <span>{texts.errors[failure ?? 'source_unavailable']}</span>
        {onRetry ? (
          <button type="button" className="block mx-auto mt-12 underline" onClick={onRetry}>
            {LINK_SEARCH_TEXTS.retry}
          </button>
        ) : (
          <span className="block mt-12">{texts.pasteAgain}</span>
        )}
      </EmptyState>
    );
  if (!data || data.status === 'pending')
    return (
      <EmptyState className="mt-28 px-12" role="status">
        <span className="block">
          {data?.status === 'pending' && data.phase === 'matching'
            ? texts.matching
            : texts.fetching}
        </span>
        {data?.status === 'pending' && data.total !== null && (
          <span className="block mt-12">
            {texts.progress
              .replace('{completed}', String(data.completed))
              .replace('{total}', String(data.total))}
          </span>
        )}
      </EmptyState>
    );
  if (data.status !== 'ready') return null;
  if (!data.items.length) return <EmptyState className="mt-28 px-12">{texts.empty}</EmptyState>;
  const group = (item: (typeof data.items)[number]) => `${item.product_id}:${item.variant_id}`;
  const rows = data.items.map((item) => ({
    ...item,
    chosen: item.candidates.find(
      (candidate) => candidate.id === (choices.data[group(item)] ?? item.selected),
    ),
  }));
  const matched = rows.filter((row) => row.chosen).length;
  const total = rows.reduce((sum, row) => sum + (row.chosen?.price ?? 0) * row.quantity, 0);
  return (
    <div className="mt-20">
      <div className="mx-12 type-body" role="status">
        <p>{texts.title}</p>
        <p className="mt-12">
          {texts.coverage
            .replace('{matched}', String(matched))
            .replace('{total}', String(rows.length))}
        </p>
        <p className="mt-12">
          {texts.sum}: {price(total)}
        </p>
        <p className="mt-12 text-text-subtle">{texts.variantNote}</p>
      </div>
      {rows.map((row) => (
        <section
          key={row.line_id}
          className="mt-28"
          aria-label={row.source?.title ?? `Товар WB ${row.product_id}`}
        >
          <div className="mx-12 type-body">
            <p>{row.source?.title ?? `Товар WB ${row.product_id}`}</p>
            <p className="mt-12 text-text-subtle">
              {texts.article.replace('{id}', row.product_id)} ·{' '}
              {texts.quantity.replace('{quantity}', String(row.quantity))}
            </p>
            {row.source && (
              <a
                className="block mt-12 underline"
                href={row.source.canonical_url}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (openLink(row.source?.canonical_url ?? '')) event.preventDefault();
                }}
              >
                {texts.source}
              </a>
            )}
          </div>
          {row.chosen ? (
            <div className="mx-12 mt-20">{compact(row.chosen)}</div>
          ) : (
            <p className="mx-12 mt-12 type-body">
              {row.code
                ? texts.itemErrors[row.code]
                : row.candidates.length
                  ? texts.manual
                  : texts.noMatch}
            </p>
          )}
          {row.candidates.length > 0 && (
            <details className="mt-12">
              <summary className="mx-12 type-body underline">{texts.alternatives}</summary>
              <ProductGrid gutter={12} className="mt-20">
                {row.candidates.map((candidate) => (
                  <div key={candidate.id}>
                    {card(candidate)}
                    <button
                      type="button"
                      className="block mx-auto mt-12 underline type-body"
                      aria-pressed={candidate.id === row.chosen?.id}
                      onClick={() =>
                        queryClient.setQueryData<Record<string, string>>(choiceKey, (old) => ({
                          ...old,
                          [group(row)]: candidate.id,
                        }))
                      }
                    >
                      {candidate.id === row.chosen?.id ? texts.chosen : texts.choose}
                    </button>
                  </div>
                ))}
              </ProductGrid>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
