import type { LinkSearchStart } from '@tema/contracts';
import { EmptyState, type SearchFieldProps } from '@tema/ui';
import type { SearchContent } from '@tema/ui/screens';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useApi } from '../api/catalog.ts';
import { ApiError } from '../api/client.ts';
import { LINK_SEARCH_TEXTS, SEARCH_PLACEHOLDER } from '../texts.ts';
import type { ProductCards } from './product-cards.tsx';
import { useSearchResults } from './search.tsx';

const LinkResults = lazy(() => import('./link-results.tsx'));
// Лишь source_search попадает в роутер; ссылка и артикул WB не уходят в GET /search.
// Одни цифры — артикул WB, paste запускает сразу, ручной ввод ждёт Enter (PLAN §6.5.1).
const sourceLike = (text: string) =>
  /^\d+$/.test(text.trim()) ||
  /[a-z][a-z0-9+.-]*:\/\/|https?:\/?\/?$|^(?:www\.|[^\s]+\.(?:ru|com)(?:\/|$))/i.test(text.trim());
export function useCatalogSearch(
  q: string | undefined,
  id: string | undefined,
  commit: (q: string | undefined, id: string | undefined) => void,
  card: ProductCards['card'],
) {
  const api = useApi();
  const [text, setText] = useState(q ?? ''),
    [pending, setPending] = useState(false),
    [error, setError] = useState<string>();
  const current = useRef({ q, id }),
    latest = useRef(commit),
    generation = useRef(0),
    abort = useRef<AbortController | null>(null),
    latestText = useRef(text);
  latest.current = commit;
  latestText.current = text;
  const publish = (next: string | undefined, searchId: string | undefined) => {
    current.current = { q: next, id: searchId };
    latest.current(next, searchId);
  };
  useEffect(() => {
    if (q !== current.current.q || id !== current.current.id) {
      generation.current++;
      abort.current?.abort();
      current.current = { q, id };
      setText(q ?? '');
      setError(undefined);
      setPending(false);
    }
  }, [q, id]);
  useEffect(
    () => () => {
      generation.current++;
      abort.current?.abort();
      setPending(false);
    },
    [],
  );
  useEffect(() => {
    if (sourceLike(text) || id) return;
    const timer = setTimeout(() => {
      const next = text.slice(0, 100) || undefined;
      if (next !== current.current.q) publish(next, undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [text, id]);
  async function start(raw: string) {
    if (raw.length > 2048) {
      setError(LINK_SEARCH_TEXTS.errors.invalid_url);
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
      const result = await api.request<LinkSearchStart>('/api/v1/search/by-link', {
        method: 'POST',
        body: { url: raw },
        signal: controller.signal,
      });
      if (ticket !== generation.current) return;
      if (result.status === 'failed') setError(LINK_SEARCH_TEXTS.errors[result.code]);
      else publish(undefined, result.search_id);
    } catch (e) {
      if (ticket === generation.current)
        setError(
          LINK_SEARCH_TEXTS.errors[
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
    setText(sourceLike(value) ? value : value.slice(0, 100));
    setError(undefined);
    setPending(false);
    if (id || q || sourceLike(value)) publish(undefined, undefined);
  };
  const search: SearchFieldProps = {
    value: text,
    placeholder: SEARCH_PLACEHOLDER,
    maxLength: 2048,
    enterKeyHint: 'search',
    onChange: (event) => change(event.target.value),
    onPaste: (event) => {
      const value = event.clipboardData.getData('text');
      if (sourceLike(value)) {
        event.preventDefault();
        change(value);
        void start(value);
      }
    },
    onKeyDown: (event) => {
      if (event.key !== 'Enter') return;
      if (sourceLike(text)) void start(text);
      else publish(text.slice(0, 100) || undefined, undefined);
      event.currentTarget.blur();
    },
  };
  const ordinary = useSearchResults(
    sourceLike(text) || pending || id || error ? undefined : q,
    card,
  );
  const custom = pending ? (
    <EmptyState className="mt-28 px-12" role="status">
      {LINK_SEARCH_TEXTS.fetching}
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
  ) : sourceLike(text) ? (
    <button
      type="button"
      className="block mx-auto mt-28 underline type-body"
      onClick={() => void start(text)}
    >
      {LINK_SEARCH_TEXTS.submit}
    </button>
  ) : undefined;
  const results: SearchContent | undefined = custom
    ? { mode: 'search', results: null, content: <div aria-live="polite">{custom}</div> }
    : ordinary;
  return { search, results };
}
