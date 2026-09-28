import { useInfiniteQuery } from '@tanstack/react-query';
import type { SearchFieldProps } from '@tema/ui';
import type { SearchContent } from '@tema/ui/screens';
import type { KeyboardEvent } from 'react';
import { SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH, searchQuery, useApi } from '../api/catalog.ts';
import { SEARCH_PLACEHOLDER, STATE_TEXTS } from '../texts.ts';
import { useSearchText } from '../ui/use-search-text.ts';
import type { ProductCards } from './product-cards.tsx';
import { productGridContent } from './product-grid.tsx';

// Поиск на месте (§5.1, §19 п. 38): главная [9319], каталог и категория. Запрос живёт в `?q=`
// экрана, выдача заменяет контент под полем. Ищем по всему каталогу, только товары.

/**
 * Поле поиска, связанное с `?q=` экрана: текст печатается сразу, в адрес уходит с задержкой
 * (`commit` — навигация с replace). Плейсхолдер — «Поиск», в избранном — «Найти в избранном».
 */
export function useSearchField(
  q: string | undefined,
  commit: (q: string | undefined) => void,
  placeholder: string = SEARCH_PLACEHOLDER,
): SearchFieldProps {
  const search = useSearchText(q, commit);
  return {
    placeholder,
    value: search.text,
    // Длиннее API не примет (400 выглядел бы как сбой сети): поле не даёт набрать и вставить
    // больше.
    maxLength: SEARCH_MAX_LENGTH,
    onChange: (event) => search.setText(event.target.value),
    enterKeyHint: 'search',
    // «Найти» на клавиатуре — искать сразу и убрать клавиатуру: выдача под ней.
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') return;
      search.flush();
      event.currentTarget.blur();
    },
  };
}

/**
 * Выдача поиска для шаблона экрана; `undefined` — запрос короче 2 символов, поиска нет и экран
 * показывает свой контент. Карточки — `useProductCards` экрана (один набор на экран).
 */
export function useSearchResults(
  q: string | undefined,
  card: ProductCards['card'],
): SearchContent | undefined {
  const api = useApi();
  const query = (q ?? '').trim();
  const searching = query.length >= SEARCH_MIN_LENGTH;
  const results = useInfiniteQuery({ ...searchQuery(api, query), enabled: searching });
  if (!searching) return undefined;
  return {
    mode: 'search',
    ...productGridContent(results, card, { empty: STATE_TEXTS.searchEmpty }),
  };
}
