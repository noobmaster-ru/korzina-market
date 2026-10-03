import type { BasketSearchStart, LinkSearchStart } from '@tema/contracts';
import { EmptyState, type SearchFieldProps } from '@tema/ui';
import type { SearchContent } from '@tema/ui/screens';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useApi } from '../api/catalog.ts';
import { ApiError } from '../api/client.ts';
import {
  BASKET_SEARCH_TEXTS,
  LINK_SEARCH_TEXTS,
  SEARCH_CLEAR_LABEL,
  SEARCH_PLACEHOLDER,
} from '../texts.ts';
import type { ProductCards } from './product-cards.tsx';
import { useSearchResults } from './search.tsx';

const LinkResults = lazy(() => import('./link-results.tsx'));
const BasketResults = lazy(() => import('./basket-results.tsx'));
export type CatalogSearchMode = 'product' | 'basket';
const basketLike = (text: string) => {
  try {
    const url = new URL(text.trim());
    return (
      ['wildberries.ru', 'www.wildberries.ru'].includes(url.hostname) &&
      /^\/basket\/?$/.test(url.pathname)
    );
  } catch {
    return false;
  }
};
// Лишь source_search попадает в роутер; ссылка и артикул WB не уходят в GET /search.
// Одни цифры — артикул WB, paste запускает сразу, ручной ввод ждёт Enter (PLAN §6.5.1).
const sourceLike = (text: string) =>
  /^\d+$/.test(text.trim()) ||
  /[a-z][a-z0-9+.-]*:\/\/|https?:\/?\/?$|^(?:www\.|[^\s]+\.(?:ru|com)(?:\/|$))/i.test(text.trim());
export function useCatalogSearch(
  q: string | undefined,
  id: string | undefined,
  basketId: string | undefined,
  commit: (q: string | undefined, id: string | undefined, basketId: string | undefined) => void,
  card: ProductCards['card'],
  compact: ProductCards['compact'],
  mode?: CatalogSearchMode,
) {
  const api = useApi();
  const [text, setText] = useState(q ?? ''),
    [pending, setPending] = useState(false),
    [error, setError] = useState<string>();
  const current = useRef({ q, id, basketId }),
    latest = useRef(commit),
    generation = useRef(0),
    abort = useRef<AbortController | null>(null),
    latestText = useRef(text);
  latest.current = commit;
  latestText.current = text;
  const publish = (next: string | undefined, searchId: string | undefined, nextBasket?: string) => {
    current.current = { q: next, id: searchId, basketId: nextBasket };
    latest.current(next, searchId, nextBasket);
  };
  useEffect(() => {
    if (
      q !== current.current.q ||
      id !== current.current.id ||
      basketId !== current.current.basketId
    ) {
      generation.current++;
      abort.current?.abort();
      current.current = { q, id, basketId };
      setText(q ?? '');
      setError(undefined);
      setPending(false);
    }
  }, [q, id, basketId]);
  useEffect(
    () => () => {
      generation.current++;
      abort.current?.abort();
      setPending(false);
    },
    [],
  );
  useEffect(() => {
    if (mode || sourceLike(text) || id || basketId) return;
    const timer = setTimeout(() => {
      const next = text.slice(0, 100) || undefined;
      if (next !== current.current.q) publish(next, undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [text, id, basketId, mode]);
  async function start(raw: string) {
    const basket = mode ? mode === 'basket' : basketLike(raw);
    if (raw.length > 2048) {
      setError(
        basket ? BASKET_SEARCH_TEXTS.errors.invalid_url : LINK_SEARCH_TEXTS.errors.invalid_url,
      );
      setPending(false);
      return;
    }
    const ticket = ++generation.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPending(true);
    setError(undefined);
    publish(undefined, undefined);
    try {
      const result = await api.request<LinkSearchStart | BasketSearchStart>(
        basket ? '/api/v1/search/by-basket' : '/api/v1/search/by-link',
        {
          method: 'POST',
          body: { url: raw },
          signal: controller.signal,
        },
      );
      if (ticket !== generation.current) return;
      if (result.status === 'failed') {
        const messages: Partial<Record<string, string>> = basket
          ? BASKET_SEARCH_TEXTS.errors
          : LINK_SEARCH_TEXTS.errors;
        setError(messages[result.code] ?? LINK_SEARCH_TEXTS.errors.source_unavailable);
      } else
        publish(
          undefined,
          basket ? undefined : result.search_id,
          basket ? result.search_id : undefined,
        );
    } catch (e) {
      if (ticket === generation.current)
        setError(
          basket
            ? BASKET_SEARCH_TEXTS.errors[
                e instanceof ApiError
                  ? (e.basketCode ?? 'source_unavailable')
                  : 'source_unavailable'
              ]
            : LINK_SEARCH_TEXTS.errors[
                e instanceof ApiError ? (e.linkCode ?? 'source_unavailable') : 'source_unavailable'
              ],
        );
    } finally {
      if (ticket === generation.current) setPending(false);
    }
  }
  const change = (value: string) => {
    generation.current++;
    abort.current?.abort();
    setText(mode || sourceLike(value) ? value : value.slice(0, 100));
    setError(undefined);
    setPending(false);
    if (id || basketId || q || sourceLike(value)) publish(undefined, undefined);
  };
  const search: SearchFieldProps = {
    value: text,
    placeholder: SEARCH_PLACEHOLDER,
    clearLabel: SEARCH_CLEAR_LABEL,
    onClear:
      text || id || basketId || pending || error
        ? () => {
            change('');
            publish(undefined, undefined);
          }
        : undefined,
    maxLength: 2048,
    enterKeyHint: 'search',
    onChange: (event) => change(event.target.value),
    onPaste: (event) => {
      const value = event.clipboardData.getData('text');
      if (sourceLike(value) || (mode && value.trim())) {
        event.preventDefault();
        change(value);
        void start(value);
      }
    },
    onKeyDown: (event) => {
      if (event.key !== 'Enter') return;
      if (sourceLike(text) || (mode && text.trim())) void start(text);
      else publish(text.slice(0, 100) || undefined, undefined);
      event.currentTarget.blur();
    },
  };
  const ordinary = useSearchResults(
    mode || sourceLike(text) || pending || id || basketId || error ? undefined : q,
    card,
  );
  const custom = pending ? (
    <EmptyState className="mt-28 px-12" role="status">
      {(mode ? mode === 'basket' : basketLike(text))
        ? BASKET_SEARCH_TEXTS.fetching
        : LINK_SEARCH_TEXTS.fetching}
    </EmptyState>
  ) : error ? (
    <>
      <EmptyState className="mt-28 px-12">{error}</EmptyState>
      <button
        type="button"
        className="block mx-auto mt-12 underline type-body"
        onClick={() => void start(text)}
      >
        {LINK_SEARCH_TEXTS.retry}
      </button>
    </>
  ) : basketId ? (
    <Suspense
      fallback={<EmptyState className="mt-28 px-12">{BASKET_SEARCH_TEXTS.matching}</EmptyState>}
    >
      <BasketResults
        id={basketId}
        card={card}
        compact={compact}
        onRetry={basketLike(text) ? () => void start(text) : undefined}
      />
    </Suspense>
  ) : id ? (
    <Suspense
      fallback={<EmptyState className="mt-28 px-12">{LINK_SEARCH_TEXTS.matching}</EmptyState>}
    >
      <LinkResults
        id={id}
        card={card}
        onSource={(sourceId, url) => {
          if (current.current.id === sourceId && !latestText.current) setText(url);
        }}
        onRetry={() => void start(text)}
      />
    </Suspense>
  ) : sourceLike(text) || (mode && text.trim()) ? (
    <button
      type="button"
      className="block mx-auto mt-28 underline type-body"
      onClick={() => void start(text)}
    >
      {mode === 'basket' ? BASKET_SEARCH_TEXTS.submit : LINK_SEARCH_TEXTS.submit}
    </button>
  ) : undefined;
  const results: SearchContent | undefined = custom
    ? { mode: 'search', results: null, content: <div aria-live="polite">{custom}</div> }
    : ordinary;
  return { search, results };
}
