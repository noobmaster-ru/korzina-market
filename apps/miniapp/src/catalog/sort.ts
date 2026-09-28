import type { SortOption } from '@tema/ui';
import { SORT_TEXTS } from '../texts.ts';

/**
 * Пункты шторки сортировки [9320] в порядке показа (TEXTS.md «Акции и сортировка»): списки
 * подкатегории и «Акций», избранные товары (§6.2).
 */
export const SORT_OPTIONS: SortOption[] = [
  { value: 'price_asc', label: SORT_TEXTS.options.price_asc },
  { value: 'price_desc', label: SORT_TEXTS.options.price_desc },
  { value: 'new', label: SORT_TEXTS.options.new },
];
