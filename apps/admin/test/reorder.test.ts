import { reorderBodySchema } from '@tema/contracts';
import { describe, expect, it } from 'vitest';
import {
  buildCategoryTree,
  categoryDeleteBlockers,
  categoryTreeOptions,
  rootCategoryOptions,
} from '../src/lib/categories.ts';
import {
  bySortOrder,
  moveItem,
  orderBody,
  reorderById,
  withIndexOrder,
} from '../src/lib/reorder.ts';
import { ids } from './helpers.ts';

const items = [{ id: ids.a }, { id: ids.b }, { id: ids.c }, { id: ids.d }];
const order = (list: readonly { id: string }[]) => list.map((item) => item.id);

describe('moveItem', () => {
  it('переносит вниз и вверх, не меняя исходный массив', () => {
    expect(order(moveItem(items, 0, 2))).toEqual([ids.b, ids.c, ids.a, ids.d]);
    expect(order(moveItem(items, 3, 0))).toEqual([ids.d, ids.a, ids.b, ids.c]);
    expect(order(items)).toEqual([ids.a, ids.b, ids.c, ids.d]);
  });

  it('индексы вне списка и перенос на себя — копия без изменений', () => {
    expect(order(moveItem(items, -1, 2))).toEqual(order(items));
    expect(order(moveItem(items, 1, 9))).toEqual(order(items));
    expect(moveItem(items, 2, 2)).not.toBe(items);
  });
});

describe('reorderById (итог перетаскивания dnd-kit)', () => {
  it('элемент встаёт на место того, над которым его отпустили', () => {
    expect(order(reorderById(items, ids.a, ids.c) ?? [])).toEqual([ids.b, ids.c, ids.a, ids.d]);
    expect(order(reorderById(items, ids.d, ids.b) ?? [])).toEqual([ids.a, ids.d, ids.b, ids.c]);
  });

  it('отпустили на место, мимо списка или чужой id — запрос не нужен', () => {
    expect(reorderById(items, ids.a, ids.a)).toBeNull();
    expect(reorderById(items, ids.a, null)).toBeNull();
    expect(reorderById(items, ids.a, undefined)).toBeNull();
    expect(reorderById(items, 'missing', ids.b)).toBeNull();
    expect(reorderById(items, ids.a, 'missing')).toBeNull();
  });

  it('тело PUT …/order — все id набора в новом порядке, по схеме контракта', () => {
    const next = reorderById(items, ids.b, ids.d) ?? [];
    const body = orderBody(next);
    expect(body).toEqual({ ids: [ids.a, ids.c, ids.d, ids.b] });
    expect(reorderBodySchema.safeParse(body).success).toBe(true);
  });

  it('после сохранения sort_order = индекс, как на сервере', () => {
    const list = [
      { id: ids.a, sort_order: 10 },
      { id: ids.b, sort_order: 3 },
    ];
    expect(withIndexOrder(list)).toEqual([
      { id: ids.a, sort_order: 0 },
      { id: ids.b, sort_order: 1 },
    ]);
  });
});

describe('bySortOrder', () => {
  it('sort_order, затем подпись (по-русски), затем id', () => {
    const list = [
      { id: ids.c, sort_order: 1, title: 'Яблоки' },
      { id: ids.b, sort_order: 1, title: 'Ёлки' },
      { id: ids.a, sort_order: 0, title: 'Чай' },
      { id: ids.d, sort_order: 1, title: 'Ёлки' },
    ];
    const sorted = [...list].sort(bySortOrder((item) => item.title));
    expect(order(sorted)).toEqual([ids.a, ids.b, ids.d, ids.c]);
  });
});

describe('дерево категорий', () => {
  const base = {
    image: null,
    image_pending: false,
    is_active: true,
    product_count: 0,
    created_at: '2026-09-27T00:00:00.000Z',
    updated_at: '2026-09-27T00:00:00.000Z',
  };
  const categories = [
    { ...base, id: 'sub-2', parent_id: 'root-1', title: 'Зелёный', sort_order: 1 },
    { ...base, id: 'root-2', parent_id: null, title: 'Кофе', sort_order: 1 },
    { ...base, id: 'root-1', parent_id: null, title: 'Чай', sort_order: 0 },
    { ...base, id: 'sub-1', parent_id: 'root-1', title: 'Чёрный', sort_order: 0 },
    { ...base, id: 'orphan', parent_id: 'gone', title: 'Сирота', sort_order: 0 },
    { ...base, id: 'sub-3', parent_id: 'root-2', title: 'Зерно', sort_order: 0, is_active: false },
  ];

  it('корневые и подкатегории — по sort_order; сироты не показываются', () => {
    const tree = buildCategoryTree(categories);
    expect(tree.map((root) => [root.id, root.children.map((child) => child.id)])).toEqual([
      ['root-1', ['sub-1', 'sub-2']],
      ['root-2', ['sub-3']],
    ]);
  });

  it('для товара выбрать можно только подкатегорию; выключенные подписаны', () => {
    const options = categoryTreeOptions(buildCategoryTree(categories), { leafOnly: true });
    expect(options[0]).toMatchObject({ value: 'root-1', selectable: false });
    expect(options[1]?.children?.[0]).toEqual({ value: 'sub-3', title: 'Зерно (выключена)' });
    const any = categoryTreeOptions(buildCategoryTree(categories));
    expect(any[0]?.selectable).toBe(true);
  });

  it('цель плитки и родитель подкатегории — только корневые', () => {
    expect(rootCategoryOptions(buildCategoryTree(categories))).toEqual([
      { value: 'root-1', label: 'Чай' },
      { value: 'root-2', label: 'Кофе' },
    ]);
  });

  it('удалить нельзя, если есть товары, подкатегории или плитка (иначе 409)', () => {
    expect(categoryDeleteBlockers({ product_count: 0 }, 0, 0)).toEqual([]);
    expect(categoryDeleteBlockers({ product_count: 0 }, 0, 1)).toEqual([
      'плитки, которые ведут сюда (1)',
    ]);
    expect(categoryDeleteBlockers({ product_count: 3 }, 2, 0)).toEqual([
      'товары (3)',
      'подкатегории (2)',
    ]);
  });
});
