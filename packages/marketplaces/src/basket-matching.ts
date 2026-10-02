import { BasketError, type BasketItem, MAX_BASKET_ITEMS, type SourceBasket } from './basket.ts';
import type { SourceProduct } from './extract.ts';
import type { Ranked } from './service.ts';
import { MarketplaceError } from './url.ts';

export const BASKET_ALTERNATIVES = 5;
export interface BasketCandidates {
  group: string;
  ranked: readonly Ranked[];
}

// Максимальное покрытие, затем суммарная релевантность. Dummy-колонки означают «нет аналога».
// Венгерский алгоритм, n ≤ 50, m ≤ 300; разные исходные группы не получают один наш товар.
export function selectBasketProducts(rows: readonly BasketCandidates[]): (string | null)[] {
  if (rows.length > MAX_BASKET_ITEMS) throw new BasketError('basket_too_large');
  const groups = new Map<string, { scores: Map<string, number>; count: number }>();
  for (const row of rows) {
    const scores = new Map<string, number>();
    for (const candidate of row.ranked.slice(0, BASKET_ALTERNATIVES)) {
      // Порог 6 — тот же предварительный порог rankSimilar; слабые совпадения не добавляем.
      if (!candidate.id || !Number.isFinite(candidate.score) || candidate.score < 6) continue;
      scores.set(
        candidate.id,
        Math.max(scores.get(candidate.id) ?? 0, Math.min(candidate.score, 1000)),
      );
    }
    const previous = groups.get(row.group);
    if (previous) {
      previous.count++;
      // Повтор исходной позиции должен иметь выбранный вариант в каждой строке.
      for (const [id, score] of previous.scores) {
        if (!scores.has(id)) previous.scores.delete(id);
        else previous.scores.set(id, Math.min(score, scores.get(id) ?? 0));
      }
    } else groups.set(row.group, { scores, count: 1 });
  }
  const entries = [...groups.entries()];
  if (!entries.length) return [];
  const ids = [...new Set(entries.flatMap(([, group]) => [...group.scores.keys()]))].sort();
  const n = entries.length;
  const m = ids.length + n;
  const u = Array<number>(n + 1).fill(0);
  const v = Array<number>(m + 1).fill(0);
  const p = Array<number>(m + 1).fill(0);
  const way = Array<number>(m + 1).fill(0);
  const coverage = rows.length * 1000 + 1;
  const cost = (row: number, column: number): number => {
    const id = ids[column - 1];
    if (!id) return 0;
    const group = entries[row - 1]?.[1];
    const score = group?.scores.get(id);
    return score === undefined ? Infinity : -(coverage + score) * (group?.count ?? 1);
  };
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const min = Array<number>(m + 1).fill(Infinity);
    const used = Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0] ?? 0;
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const current = cost(i0, j) - (u[i0] ?? 0) - (v[j] ?? 0);
        if (current < (min[j] ?? Infinity)) {
          min[j] = current;
          way[j] = j0;
        }
        if ((min[j] ?? Infinity) < delta) {
          delta = min[j] ?? Infinity;
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          const index = p[j] ?? 0;
          u[index] = (u[index] ?? 0) + delta;
          v[j] = (v[j] ?? 0) - delta;
        } else min[j] = (min[j] ?? Infinity) - delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0] ?? 0;
      p[j0] = p[j1] ?? 0;
      j0 = j1;
    } while (j0 !== 0);
  }
  const selected = new Map<string, string | null>();
  for (let j = 1; j <= m; j++) {
    const entry = entries[(p[j] ?? 0) - 1];
    if (entry) selected.set(entry[0], ids[j - 1] ?? null);
  }
  return rows.map((row) => selected.get(row.group) ?? null);
}

export interface MatchedBasketItem extends BasketItem {
  source?: SourceProduct;
  ranked: Ranked[];
  selected: string | null;
  code?: 'source_unavailable' | 'title_not_found' | 'matching_failed';
}
export async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let cancel = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(new MarketplaceError('source_unavailable'));
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
export async function matchBasket(
  basket: SourceBasket,
  options: {
    signal: AbortSignal;
    resolve(productId: string, signal: AbortSignal): Promise<SourceProduct>;
    rank(source: SourceProduct, signal: AbortSignal): Promise<Ranked[]>;
    progress?(items: readonly MatchedBasketItem[], total: number): Promise<void>;
  },
): Promise<MatchedBasketItem[]> {
  if (basket.items.length > MAX_BASKET_ITEMS) throw new BasketError('basket_too_large');
  const items: MatchedBasketItem[] = [];
  const metadata = new Map<string, Omit<MatchedBasketItem, keyof BasketItem | 'selected'>>();
  // Последовательно, без N клиентских POST; повторный nmId получает те же публичные метаданные.
  for (const item of basket.items) {
    let result = metadata.get(item.product_id);
    if (!result) {
      try {
        if (options.signal.aborted) throw new MarketplaceError('source_unavailable');
        const source = await abortable(
          options.resolve(item.product_id, options.signal),
          options.signal,
        );
        if (source.marketplace !== 'wildberries' || source.product_id !== item.product_id)
          throw new MarketplaceError('source_unavailable');
        try {
          const ranked = await abortable(options.rank(source, options.signal), options.signal);
          result = { source, ranked: ranked.slice(0, BASKET_ALTERNATIVES) };
        } catch {
          result = { source, ranked: [], code: 'matching_failed' };
        }
      } catch (error) {
        result = {
          ranked: [],
          code:
            error instanceof MarketplaceError && error.code === 'title_not_found'
              ? 'title_not_found'
              : 'source_unavailable',
        };
      }
      metadata.set(item.product_id, result);
    }
    items.push({ ...item, ...result, selected: null });
    await options.progress?.(items, basket.items.length);
  }
  const selected = selectBasketProducts(
    items.map((item) => ({ group: `${item.product_id}:${item.variant_id}`, ranked: item.ranked })),
  );
  return items.map((item, i) => ({ ...item, selected: selected[i] ?? null }));
}
