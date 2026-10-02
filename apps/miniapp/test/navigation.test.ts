import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, isNotFound } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import type { ApiClient } from '../src/api/client.ts';
import {
  filterCategoryIds,
  validateFavoritesSearch,
  validateQuerySearch,
  validateSheetSearch,
  validateSortSearch,
  validateSupplierFilterSearch,
} from '../src/navigation/search.ts';
import { isTab, parseTabParams, TABS } from '../src/navigation/tabs.ts';
import { createAppRouter } from '../src/router.ts';

describe('$tab (§5.1)', () => {
  it('табы — home, catalog, favorites, profile', () => {
    expect(TABS).toEqual(['home', 'catalog', 'favorites', 'profile']);
    for (const tab of TABS) {
      expect(isTab(tab)).toBe(true);
      expect(parseTabParams({ tab })).toEqual({ tab });
    }
  });

  it.each(['settings', 'Home', '', 'p', '__proto__', 'toString'])('%j — notFound', (tab) => {
    expect(isTab(tab)).toBe(false);
    let thrown: unknown;
    try {
      parseTabParams({ tab });
    } catch (error) {
      thrown = error;
    }
    expect(isNotFound(thrown)).toBe(true);
  });
});

describe('search-параметры', () => {
  it('?sheet= — только известные шторки', () => {
    expect(validateSheetSearch({ sheet: 'payment' })).toEqual({ sheet: 'payment' });
    expect(validateSheetSearch({ sheet: 'sort' })).toEqual({ sheet: 'sort' });
    expect(validateSheetSearch({ sheet: 'bogus' })).toEqual({ sheet: undefined });
    expect(validateSheetSearch({})).toEqual({ sheet: undefined });
  });

  it('?q= — строка, даже если роутер разобрал её как число или boolean', () => {
    expect(validateQuerySearch({ q: 'iphone 15' })).toEqual({ q: 'iphone 15' });
    expect(validateQuerySearch({ q: 123 })).toEqual({ q: '123' });
    expect(validateQuerySearch({ q: true })).toEqual({ q: 'true' });
    expect(validateQuerySearch({ q: '' })).toEqual({ q: undefined });
    expect(validateQuerySearch({ q: { a: 1 } })).toEqual({ q: undefined });
  });
  it('поиск по ссылке хранит только UUID; текст ограничен 100, избранное сохраняет прежний режим', () => {
    const id = '12345678-1234-1234-1234-123456789abc';
    expect(validateQuerySearch({ q: 'https://ozon.ru/product/123/', source_search: id })).toEqual({
      q: undefined,
      source_search: id,
    });
    expect(validateQuerySearch({ source_search: '-'.repeat(36) })).toEqual({ q: undefined });
    expect(validateQuerySearch({ q: 'a'.repeat(200) }).q).toHaveLength(100);
    expect(
      validateFavoritesSearch({ q: 'https://ozon.ru/product/123/', source_search: id }),
    ).toEqual({ q: 'https://ozon.ru/product/123/', kind: undefined, sort: undefined });
  });
  it('корзина хранит только UUID, исключает ссылку/q/одиночный поиск и не меняет избранное', () => {
    const id = '12345678-1234-1234-1234-123456789abc';
    const raw = 'https://www.wildberries.ru/basket?shareId=private-fixture';
    expect(validateQuerySearch({ q: raw, basket_search: id, source_search: id })).toEqual({
      q: undefined,
      basket_search: id,
    });
    expect(validateQuerySearch({ basket_search: raw })).toEqual({ q: undefined });
    expect(validateFavoritesSearch({ q: 'штаны', basket_search: id })).toEqual({
      q: 'штаны',
      sort: undefined,
      kind: undefined,
    });
  });

  it('?sort= — «Дешевле» и «Дороже»; «Новинки» и мусор — без параметра (§19 п. 35)', () => {
    expect(validateSortSearch({ sort: 'price_asc' })).toEqual({ sort: 'price_asc' });
    expect(validateSortSearch({ sort: 'price_desc' })).toEqual({ sort: 'price_desc' });
    expect(validateSortSearch({ sort: 'new' })).toEqual({ sort: undefined });
    expect(validateSortSearch({ sort: 'cheap' })).toEqual({ sort: undefined });
    expect(validateSortSearch({})).toEqual({ sort: undefined });
  });

  it('?categories= — фильтр поставщиков: id через запятую, без пустых и повторов (§19 п. 34)', () => {
    expect(validateSupplierFilterSearch({ categories: 'a,b' })).toEqual({ categories: 'a,b' });
    expect(validateSupplierFilterSearch({ categories: 'a,,b,a, ' })).toEqual({
      categories: 'a,b',
    });
    expect(validateSupplierFilterSearch({ categories: ',' })).toEqual({ categories: undefined });
    expect(validateSupplierFilterSearch({})).toEqual({ categories: undefined });
    expect(filterCategoryIds('a,b')).toEqual(['a', 'b']);
    expect(filterCategoryIds(undefined)).toEqual([]);
  });

  it('избранное: ?kind=suppliers — таб «Поставщики», «Товары» и мусор — без параметра', () => {
    expect(validateFavoritesSearch({ kind: 'suppliers', q: 'костюм', sort: 'price_asc' })).toEqual({
      kind: 'suppliers',
      q: 'костюм',
      sort: 'price_asc',
    });
    for (const kind of ['products', 'Suppliers', 1, undefined]) {
      expect(validateFavoritesSearch({ kind })).toEqual({
        kind: undefined,
        q: undefined,
        sort: undefined,
      });
    }
  });
});

// Launch params так, как их кладёт Telegram во фрагмент URL (§5.1, §5.2).
const LAUNCH_HASH =
  '#tgWebAppData=query_id%3DAA%26user%3D%257B%2522id%2522%253A1%257D%26auth_date%3D1%26hash%3Dx' +
  '&tgWebAppVersion=8.0&tgWebAppPlatform=ios&tgWebAppThemeParams=%7B%7D';

async function open(url: string) {
  const router = createAppRouter(
    {
      queryClient: new QueryClient(),
      api: {} as ApiClient,
      platform: { inTelegram: false, rawInitData: undefined },
    },
    createMemoryHistory({ initialEntries: [url] }),
  );
  await router.load();
  const { matches } = router.state;
  const leaf = matches.at(-1);
  return {
    router,
    pathname: router.state.location.pathname,
    routeId: leaf?.routeId,
    params: leaf?.params,
    search: leaf?.search,
    // notFound из params.parse помечает match маршрута /$tab; путь без маршрута —
    // глобальный notFound, его рисует корень (_notFound).
    notFound: matches.some((match) => match.status === 'notFound' || match._notFound === true),
  };
}

describe('роутер (§5.1)', () => {
  it('/ → /home (replace), launch params во фрагменте не мешают', async () => {
    const page = await open(`/?v=42${LAUNCH_HASH}`);
    expect(page.pathname).toBe('/home');
    expect(page.routeId).toBe('/home');
    expect(page.router.history.length).toBe(1);
  });

  it('таб с launch params во фрагменте открывается как есть', async () => {
    const page = await open(`/catalog${LAUNCH_HASH}`);
    expect(page.routeId).toBe('/catalog');
    expect(page.notFound).toBe(false);
  });

  it.each([
    ['/home/p/42', '/$tab/p/$productId', { tab: 'home', productId: '42' }],
    ['/favorites/s/7', '/$tab/s/$supplierId', { tab: 'favorites', supplierId: '7' }],
    ['/catalog/c/1', '/$tab/c/$categoryId/', { tab: 'catalog', categoryId: '1' }],
    [
      '/catalog/c/1/2',
      '/$tab/c/$categoryId/$subId',
      { tab: 'catalog', categoryId: '1', subId: '2' },
    ],
    ['/catalog/suppliers', '/$tab/suppliers', { tab: 'catalog' }],
    ['/catalog/promo', '/$tab/promo', { tab: 'catalog' }],
    ['/profile/suppliers', '/$tab/suppliers', { tab: 'profile' }],
  ])('%s → %s', async (url, routeId, params) => {
    const page = await open(url);
    expect(page.notFound).toBe(false);
    expect(page.routeId).toBe(routeId);
    expect(page.params).toEqual(params);
  });

  it.each([
    ['/profile', '/profile/'],
    ['/profile/settings', '/profile/settings'],
    ['/profile/faq', '/profile/faq'],
  ])('%s → %s', async (url, routeId) => {
    const page = await open(url);
    expect(page.routeId).toBe(routeId);
  });

  it.each(['/foo/p/42', '/settings/s/1', '/home/settings', '/catalog/faq', '/unknown'])(
    '%s — не найдено',
    async (url) => {
      expect((await open(url)).notFound).toBe(true);
    },
  );

  it('поиск на главной — ?q=, без JSON-кавычек', async () => {
    const page = await open('/home?q=123');
    expect(page.search).toMatchObject({ q: '123' });
    expect(page.router.buildLocation({ to: '/home', search: { q: '123' } }).href).toBe(
      '/home?q=123',
    );
  });

  it('шторка — ?sheet= поверх любого экрана', async () => {
    const page = await open('/catalog/p/1?sheet=contacts');
    expect(page.search).toMatchObject({ sheet: 'contacts' });
    expect((await open('/catalog/p/1?sheet=nope')).search).toMatchObject({ sheet: undefined });
  });
});
