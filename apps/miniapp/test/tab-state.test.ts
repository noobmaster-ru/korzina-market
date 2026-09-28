import { describe, expect, it } from 'vitest';
import { parentPath, TAB_ROOTS, tabOfPath } from '../src/navigation/tabs.ts';
import {
  applyScreen,
  INITIAL_TABS_STATE,
  type ResolvedScreen,
  type TabsState,
  withoutSheet,
} from '../src/shell/tab-state.ts';

function at(
  pathname: string,
  key: string,
  extra: Partial<Omit<ResolvedScreen, 'pathname' | 'key'>> = {},
): ResolvedScreen {
  return {
    key,
    index: extra.index ?? 0,
    pathname,
    routeId: extra.routeId ?? pathname,
    searchStr: extra.searchStr ?? '',
    params: extra.params ?? {},
    search: extra.search ?? {},
    notFound: extra.notFound ?? false,
  };
}

function go(...steps: ResolvedScreen[]): TabsState {
  return steps.reduce(applyScreen, INITIAL_TABS_STATE);
}

describe('tabOfPath (§5.1)', () => {
  it.each([
    ['/home', 'home'],
    ['/catalog', 'catalog'],
    ['/catalog/p/1', 'catalog'],
    ['/favorites/s/7', 'favorites'],
    ['/profile', 'profile'],
    ['/profile/faq', 'profile'],
    ['/home/c/1/2', 'home'],
  ])('%s → %s', (pathname, tab) => {
    expect(tabOfPath(pathname)).toBe(tab);
  });

  it.each(['/', '/unknown', '/settings/s/1', '', '/Home'])('%j — не таб', (pathname) => {
    expect(tabOfPath(pathname)).toBeUndefined();
  });

  it('корни табов — это пути табов', () => {
    for (const [tab, root] of Object.entries(TAB_ROOTS)) {
      expect(tabOfPath(root)).toBe(tab);
    }
  });
});

describe('withoutSheet', () => {
  it.each([
    ['', ''],
    ['?sheet=contacts', ''],
    ['?q=iphone%2015&sheet=sort', '?q=iphone%2015'],
    ['?sheet=sort&q=a+b', '?q=a+b'],
    ['?sheetish=1&sheet', '?sheetish=1'],
    ['?q=1', '?q=1'],
  ])('%j → %j', (input, output) => {
    expect(withoutSheet(input)).toBe(output);
  });
});

describe('applyScreen', () => {
  it('первый переход открывает таб с ключом записи истории', () => {
    const state = go(at('/home', 'k1'));
    expect(state.active).toBe('home');
    expect(state.entries.home).toMatchObject({ key: 'k1', pathname: '/home', href: '/home' });
  });

  it('другой таб — своя запись, прежний таб не меняется', () => {
    const state = go(
      at('/home', 'k1'),
      at('/catalog/p/1', 'k2', { routeId: '/$tab/p/$productId' }),
    );
    expect(state.active).toBe('catalog');
    expect(state.entries.home?.key).toBe('k1');
    expect(state.entries.catalog).toMatchObject({ key: 'k2', routeId: '/$tab/p/$productId' });
  });

  it('тот же путь с другим search — тот же экземпляр экрана (поиск на месте, ?q=)', () => {
    const state = go(
      at('/home', 'k1'),
      at('/home', 'k2', { searchStr: '?q=abc', search: { q: 'abc' } }),
    );
    expect(state.entries.home).toMatchObject({ key: 'k1', href: '/home?q=abc' });
    expect(state.entries.home?.search).toEqual({ q: 'abc' });
  });

  it('возврат на таб по его href — тот же экземпляр', () => {
    const state = go(
      at('/catalog/c/1', 'k1', { routeId: '/$tab/c/$categoryId/' }),
      at('/home', 'k2'),
      at('/catalog/c/1', 'k3', { routeId: '/$tab/c/$categoryId/' }),
    );
    expect(state.active).toBe('catalog');
    expect(state.entries.catalog?.key).toBe('k1');
  });

  it('новый путь в табе — новый экземпляр с ключом новой записи', () => {
    const state = go(
      at('/catalog', 'k1'),
      at('/catalog/c/1', 'k2', { routeId: '/$tab/c/$categoryId/' }),
    );
    expect(state.entries.catalog?.key).toBe('k2');
  });

  it('«назад» — ключ прежней записи (по нему вернётся прокрутка)', () => {
    const state = go(
      at('/catalog', 'k1'),
      at('/catalog/c/1', 'k2', { routeId: '/$tab/c/$categoryId/' }),
      at('/catalog', 'k1'),
    );
    expect(state.entries.catalog?.key).toBe('k1');
  });

  it('шторка не попадает в href таба', () => {
    const state = go(
      at('/catalog/p/1', 'k1', {
        routeId: '/$tab/p/$productId',
        searchStr: '?sheet=contacts',
        search: { sheet: 'contacts' },
      }),
    );
    expect(state.entries.catalog?.href).toBe('/catalog/p/1');
    // Сам search экрана шторку видит: её открывает экран (§5.1).
    expect(state.entries.catalog?.search).toEqual({ sheet: 'contacts' });
  });

  it('замена адреса (?q= с replace) — новый ключ записи, «назад» на неё находит тот же экран', () => {
    const state = go(
      at('/home', 'k1', { index: 0 }),
      at('/home', 'k1b', { index: 0, searchStr: '?q=abc', search: { q: 'abc' } }),
      at('/home/p/1', 'k2', { index: 1, routeId: '/$tab/p/$productId' }),
      at('/home', 'k1b', { index: 0, searchStr: '?q=abc', search: { q: 'abc' } }),
    );
    // Ключ заменённой записи ведёт на прежний экран; прежний ключ индекса 0 не вернуть.
    expect(state.history).toEqual({
      k1b: { instance: 'k1', index: 0 },
      k2: { instance: 'k2', index: 1 },
    });
    expect(state.entries.home).toMatchObject({ key: 'k1', href: '/home?q=abc', index: 0 });
  });

  it('переход вглубь таба — запоминается предыдущий экран таба', () => {
    const state = go(
      at('/catalog', 'k1', { index: 0 }),
      at('/catalog/c/1', 'k2', { index: 1, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog/c/1/2', 'k3', { index: 2, routeId: '/$tab/c/$categoryId/$subId' }),
    );
    expect(state.back).toEqual({
      k2: { index: 0, href: '/catalog', instance: 'k1' },
      k3: { index: 1, href: '/catalog/c/1', instance: 'k2' },
    });
  });

  it('возврат на таб — тот же экран с новым индексом, «откуда пришли» не меняется', () => {
    const state = go(
      at('/catalog', 'k1', { index: 0 }),
      at('/catalog/c/1', 'k2', { index: 1, routeId: '/$tab/c/$categoryId/' }),
      at('/home', 'k3', { index: 2 }),
      at('/catalog/c/1', 'k4', { index: 3, routeId: '/$tab/c/$categoryId/' }),
    );
    expect(state.entries.catalog).toMatchObject({ key: 'k2', index: 3 });
    expect(state.back).toEqual({ k2: { index: 0, href: '/catalog', instance: 'k1' } });
  });

  it('«назад» по истории — не переход вглубь: цель прежняя', () => {
    const state = go(
      at('/catalog', 'k1', { index: 0 }),
      at('/catalog/c/1', 'k2', { index: 1, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog', 'k1', { index: 0 }),
    );
    expect(state.back).toEqual({ k2: { index: 0, href: '/catalog', instance: 'k1' } });
    expect(state.position).toBe(0);
  });

  it('замена записи другим экраном — цель «назад» на неё больше не действует', () => {
    const state = go(
      at('/catalog', 'k1', { index: 0 }),
      at('/catalog/c/1', 'k2', { index: 1, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog', 'k1', { index: 0 }),
      at('/catalog/promo', 'k5', { index: 0, routeId: '/$tab/promo' }),
    );
    expect(state.back).toEqual({});
    expect(Object.keys(state.history)).toEqual(['k2', 'k5']);
  });

  it('переход вперёд обрезает историю после текущей записи вместе с целями «назад» на неё', () => {
    // Ревью этапа 3.3: главная 0, каталог 1, категория X 2, главная 3, категория H главной 4,
    // каталог (X) 5; «назад» с X — прыжок на 1; дальше X2 (2) и Y (3) — записи 2…5 переписаны.
    const state = go(
      at('/home', 'h0', { index: 0 }),
      at('/catalog', 'c1', { index: 1 }),
      at('/catalog/c/X', 'x2', { index: 2, routeId: '/$tab/c/$categoryId/' }),
      at('/home', 'h3', { index: 3 }),
      at('/home/c/H', 'h4', { index: 4, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog/c/X', 'x5', { index: 5, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog', 'c1', { index: 1 }),
      at('/catalog/c/X2', 'y2', { index: 2, routeId: '/$tab/c/$categoryId/' }),
      at('/catalog/c/X2/Y', 'y3', { index: 3, routeId: '/$tab/c/$categoryId/$subId' }),
      // Возврат на главную — снова H, уже на записи 4 новой истории.
      at('/home/c/H', 'h6', { index: 4, routeId: '/$tab/c/$categoryId/' }),
    );
    // Цель H указывала на запись 3 (главная) — её больше нет: «назад» уйдёт к родителю, а не
    // в каталог (запись 3 теперь — Y).
    expect(state.back.h4).toBeUndefined();
    expect(state.entries.home).toMatchObject({ key: 'h4', index: 4 });
    expect(state.back.y2).toEqual({ index: 1, href: '/catalog', instance: 'c1' });
    expect(state.back.y3).toEqual({ index: 2, href: '/catalog/c/X2', instance: 'y2' });
    expect(state.history.x2).toBeUndefined();
    expect(state.history.x5).toBeUndefined();
  });

  it('«не найдено» снимает активный таб и не трогает записи табов', () => {
    const before = go(at('/home', 'k1'));
    const state = applyScreen(before, at('/home/settings', 'k2', { notFound: true, index: 1 }));
    expect(state.active).toBeUndefined();
    expect(state.entries).toBe(before.entries);
    // Запись истории у «не найдено» своя: позиция сдвигается.
    expect(state.position).toBe(1);
    expect(applyScreen(before, at('/unknown', 'k3')).active).toBeUndefined();
  });
});

describe('parentPath — «назад» без предыдущего экрана в истории', () => {
  it.each([
    ['/catalog/c/1/2', '/catalog/c/1'],
    ['/home/c/1/1', '/home/c/1'],
    ['/catalog/c/1', '/catalog'],
    ['/home/promo', '/home'],
    ['/favorites/s/7', '/favorites'],
    ['/profile/faq', '/profile'],
  ])('%s → %s', (pathname, parent) => {
    expect(parentPath(pathname)).toBe(parent);
  });
});
