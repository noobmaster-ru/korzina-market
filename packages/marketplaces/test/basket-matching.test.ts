import { describe, expect, it, vi } from 'vitest';
import type { SourceBasket } from '../src/basket.ts';
import { matchBasket, selectBasketProducts } from '../src/basket-matching.ts';
import type { SourceProduct } from '../src/extract.ts';
import { MarketplaceError, productLink } from '../src/url.ts';

describe('выбор корзины целиком', () => {
  it('берёт альтернативу, чтобы покрыть обе позиции вместо жадного дублирования', () => {
    expect(
      selectBasketProducts([
        {
          group: 'first',
          ranked: [
            { id: 'A', score: 10 },
            { id: 'B', score: 9 },
          ],
        },
        { group: 'second', ranked: [{ id: 'A', score: 8 }] },
      ]),
    ).toEqual(['B', 'A']);
  });
  it('покрытие важнее одного высокого score; слабое совпадение не становится аналогом', () => {
    expect(
      selectBasketProducts([
        {
          group: 'first',
          ranked: [
            { id: 'A', score: 100 },
            { id: 'B', score: 6 },
          ],
        },
        { group: 'second', ranked: [{ id: 'A', score: 6 }] },
        { group: 'third', ranked: [{ id: 'C', score: 5 }] },
      ]),
    ).toEqual(['B', 'A', null]);
  });
  it('повтор одной позиции может использовать тот же аналог; другой вариант — другая группа', () => {
    const rows = [
      { group: '1:10', ranked: [{ id: 'A', score: 10 }] },
      { group: '1:10', ranked: [{ id: 'A', score: 10 }] },
      { group: '1:11', ranked: [{ id: 'A', score: 10 }] },
    ];
    expect(selectBasketProducts(rows)).toEqual(['A', 'A', null]);
  });
  it('пустые/невалидные кандидаты остаются без аналога; равные оценки стабильны', () => {
    expect(selectBasketProducts([])).toEqual([]);
    expect(selectBasketProducts([{ group: 'a', ranked: [{ id: 'A', score: NaN }] }])).toEqual([
      null,
    ]);
    const rows = [
      {
        group: 'a',
        ranked: [
          { id: 'B', score: 10 },
          { id: 'A', score: 10 },
        ],
      },
      {
        group: 'b',
        ranked: [
          { id: 'A', score: 10 },
          { id: 'B', score: 10 },
        ],
      },
    ];
    expect(selectBasketProducts(rows)).toEqual(selectBasketProducts(rows));
    expect(new Set(selectBasketProducts(rows)).size).toBe(2);
  });
  it('соответствует полному перебору маленьких корзин по покрытию и релевантности', () => {
    let seed = 19;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };
    for (let example = 0; example < 40; example++) {
      const rows = Array.from({ length: 4 }, (_, i) => ({
        group: String(i),
        ranked: ['A', 'B', 'C', 'D'].flatMap((id) =>
          random() % 3 ? [{ id, score: 6 + (random() % 20) }] : [],
        ),
      }));
      let best = { covered: 0, score: 0 };
      function enumerate(index: number, used: Set<string>, covered: number, score: number) {
        if (index === rows.length) {
          if (covered > best.covered || (covered === best.covered && score > best.score))
            best = { covered, score };
          return;
        }
        enumerate(index + 1, used, covered, score);
        for (const candidate of rows[index]?.ranked ?? [])
          if (!used.has(candidate.id)) {
            const next = new Set(used);
            next.add(candidate.id);
            enumerate(index + 1, next, covered + 1, score + candidate.score);
          }
      }
      enumerate(0, new Set(), 0, 0);
      const chosen = selectBasketProducts(rows);
      expect({
        covered: chosen.filter(Boolean).length,
        score: chosen.reduce(
          (sum, id, i) => sum + (rows[i]?.ranked.find((c) => c.id === id)?.score ?? 0),
          0,
        ),
      }).toEqual(best);
    }
  });
  it('обрабатывает 50 позиций без дублирования; 51 явно отклоняется', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      group: String(i),
      ranked: Array.from({ length: 5 }, (_, j) => ({ id: `${i}:${j}`, score: 10 - j })),
    }));
    expect(selectBasketProducts(rows).filter(Boolean)).toHaveLength(50);
    expect(new Set(selectBasketProducts(rows)).size).toBe(50);
    expect(() => selectBasketProducts([...rows, rows[0] ?? { group: '', ranked: [] }])).toThrow(
      'basket_too_large',
    );
  });
});

const basket: SourceBasket = {
  marketplace: 'wildberries',
  fetched_at: '2026-10-02T00:00:00Z',
  items: [
    { line_id: '0', product_id: '1', variant_id: '10', quantity: 2 },
    { line_id: '1', product_id: '2', variant_id: '20', quantity: 1 },
    { line_id: '2', product_id: '1', variant_id: '11', quantity: 3 },
  ],
};
function source(id: string): SourceProduct {
  return {
    ...productLink(new URL(`https://www.wildberries.ru/catalog/${id}/detail.aspx`)),
    title: `Исходный товар ${id}`,
    attributes: {},
    parser_version: '1',
    extraction_method: 'wb-cdn',
    fetched_at: basket.fetched_at,
  };
}
describe('подбор по позициям, повтор/ошибка/отмена', () => {
  it('не создаёт отдельные загрузки/ранжирование для вариантов одного nmId', async () => {
    const resolve = vi.fn(async (id: string) => source(id));
    const rank = vi.fn(async (product: SourceProduct) => [{ id: product.product_id, score: 10 }]);
    const progress: number[] = [];
    const result = await matchBasket(basket, {
      signal: AbortSignal.timeout(1000),
      resolve,
      rank,
      progress: async (items) => {
        progress.push(items.length);
      },
    });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(rank).toHaveBeenCalledTimes(2);
    expect(progress).toEqual([1, 2, 3]);
    expect(result.map((item) => [item.quantity, item.variant_id])).toEqual([
      [2, '10'],
      [1, '20'],
      [3, '11'],
    ]);
    expect(result.filter((item) => item.selected)).toHaveLength(2);
  });
  it('ошибка одной карточки не теряет остальные позиции и известное количество', async () => {
    const result = await matchBasket(basket, {
      signal: AbortSignal.timeout(1000),
      resolve: async (id) => {
        if (id === '2') throw new MarketplaceError('title_not_found');
        return source(id);
      },
      rank: async (product) => [{ id: product.product_id, score: 10 }],
    });
    expect(result[0]?.source?.title).toBe('Исходный товар 1');
    expect(result[1]).toMatchObject({
      product_id: '2',
      quantity: 1,
      code: 'title_not_found',
      selected: null,
    });
    expect(result).toHaveLength(3);
  });
  it('не принимает чужую карточку или сбой ранжирования за найденный аналог', async () => {
    const result = await matchBasket(basket, {
      signal: AbortSignal.timeout(1000),
      resolve: async (id) => source(id === '2' ? '3' : id),
      rank: async () => {
        throw new Error('database');
      },
    });
    expect(result[0]?.code).toBe('matching_failed');
    expect(result[1]?.code).toBe('source_unavailable');
    expect(result.every((item) => !item.selected)).toBe(true);
  });
  it('отмена прерывает зависший источник, сохраняет конечные состояния и не запускает следующий', async () => {
    const abort = new AbortController();
    const resolve = vi.fn(() => new Promise<SourceProduct>(() => undefined));
    const work = matchBasket(basket, { signal: abort.signal, resolve, rank: async () => [] });
    abort.abort();
    const result = await work;
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(3);
    expect(result.every((item) => item.code === 'source_unavailable')).toBe(true);
  });
});
