import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { WB_GUIDE_TEXTS } from '../src/catalog/wb-guide-texts.ts';
import { BACK_LABEL, CATALOG_TEXTS, PRODUCT_TEXTS, SORT_TEXTS, STATE_TEXTS } from '../src/texts.ts';
import { BLOUSES, boot, DRESSES, photo, product, uuid, WOMEN } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Каталог, категория, списки и «Акции» (этап 3.3, PLAN §2.2): данные, переходы в стеке таба,
// сортировка через ?sort= и шторку ?sheet=sort [9320], кнопка «назад».

afterEach(unmountAll);

const LIST = [product(21, 'Блузка в клетку', 170_000), product(22, 'Рубашка', 50_000)];
const PROMO = [
  product(31, 'Костюм двойка', 99_900, {
    old_price: 150_000,
    discount_percent: 33,
    is_hot: true,
    // Точки рисуются от двух фото.
    images: [photo('p31'), photo('p31b')],
  }),
];
const FOUND = [product(41, 'Штаны', 250_000)];

const WOMEN_RESPONSE = {
  id: WOMEN,
  title: 'Женщинам',
  parent_id: null,
  children: [
    { id: BLOUSES, title: 'Блузки и рубашки', image: photo('blouses') },
    { id: DRESSES, title: 'Платья', image: null },
  ],
};

function catalogApi(path: string, _options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === `/api/v1/categories/${WOMEN}`) return WOMEN_RESPONSE;
  if (/^\/api\/v1\/categories\/[^/]+\/products$/.test(url.pathname)) {
    return { items: LIST, next_cursor: null };
  }
  if (url.pathname === '/api/v1/promo/products') return { items: PROMO, next_cursor: null };
  if (url.pathname === '/api/v1/hot/list') return { items: PROMO, next_cursor: null };
  if (url.pathname === '/api/v1/search') return { items: FOUND, next_cursor: null };
  throw new ApiError(404, 'not_found', `нет ${path}`);
}

/** Запросы к пути: search-параметры каждого. */
const requestsTo = (requests: Array<{ path: string }>, pathname: string) =>
  requests
    .map(({ path }) => new URL(path, 'https://app.test'))
    .filter((url) => url.pathname === pathname)
    .map((url) => Object.fromEntries(url.searchParams));

type App = Awaited<ReturnType<typeof renderApp>>;

function button(app: App, name: string): HTMLButtonElement | null {
  return (
    [...app.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (element) =>
        element.getAttribute('aria-label') === name || element.textContent?.trim() === name,
    ) ?? null
  );
}

describe('каталог [9297]', () => {
  it('две кнопки WB вместо категорий, без запросов; инструкция открывается в том же табе', async () => {
    const app = await renderApp('/catalog', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(button(app, WB_GUIDE_TEXTS.product.action)).not.toBeNull());
    expect(button(app, WB_GUIDE_TEXTS.basket.action)).not.toBeNull();
    expect(button(app, 'Женщинам')).toBeNull();
    expect(app.requests).toEqual([]);

    await app.click(button(app, WB_GUIDE_TEXTS.product.action));
    expect(app.router.state.location.pathname).toBe('/catalog/wb-product');
    expect(app.pane('catalog')?.textContent).toContain(WB_GUIDE_TEXTS.instructions);
    expect(app.visible('catalog')).toBe(true);
  });

  it('без доступа — тот же каталог, без замка [9328, решение 5]', async () => {
    const app = await renderApp('/catalog', {
      boot: boot({ access: 'inactive' }),
      api: catalogApi,
    });
    await vi.waitFor(() => expect(button(app, WB_GUIDE_TEXTS.product.action)).not.toBeNull());
    await app.click(button(app, WB_GUIDE_TEXTS.basket.action));
    expect(app.router.state.location.pathname).toBe('/catalog/wb-basket');
    expect(app.pane('catalog')?.textContent).toContain('shareId');
  });

  it('поиск на месте: ?q= от 2 символов — выдача вместо плиток (§19 п. 38)', async () => {
    const app = await renderApp('/catalog?q=Штаны', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(FOUND[0]?.title));
    expect(requestsTo(app.requests, '/api/v1/search')).toEqual([{ q: 'Штаны' }]);
    expect(button(app, 'Акции')).toBeNull();
    // Карточка выдачи открывает товар в стеке каталога.
    expect(
      app.pane('catalog')?.querySelector(`a[href="/catalog/p/${FOUND[0]?.id}"]`),
    ).not.toBeNull();
  });

  it('поле принимает URL до 2048 символов; текст ограничивается отдельно (§6.5.7)', async () => {
    const app = await renderApp('/catalog', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.pane('catalog')?.querySelector('input')).not.toBeNull());
    expect(app.pane('catalog')?.querySelector('input')?.maxLength).toBe(2048);
  });

  it('пустая выдача — «Товары не найдены» [9461]', async () => {
    const app = await renderApp('/catalog?q=Шуба', {
      boot: boot(),
      api: (path, options) =>
        path.startsWith('/api/v1/search')
          ? { items: [], next_cursor: null }
          : catalogApi(path, options),
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.searchEmpty));
  });
});

describe('категория [9299]', () => {
  it('строки и заголовок — сразу из дерева; миниатюры — после ответа', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const app = await renderApp(`/catalog/c/${WOMEN}`, {
      boot: boot(),
      api: (path, options) => held.then(() => catalogApi(path, options)),
    });
    const pane = () => app.pane('catalog');
    await vi.waitFor(() => expect(pane()?.querySelector('h1')?.textContent).toBe('Женщинам'));
    expect(pane()?.textContent).toContain(CATALOG_TEXTS.allProducts);
    expect(pane()?.textContent).toContain('Блузки и рубашки');
    expect(pane()?.textContent).toContain('Платья');
    expect(pane()?.querySelector('picture')).toBeNull();
    expect(button(app, 'Блузки и рубашки')?.querySelector('img')?.getAttribute('src')).toBe(
      '/catalog-icons/blouse.svg',
    );
    expect(button(app, 'Платья')?.querySelector('img')?.getAttribute('src')).toBe(
      '/catalog-icons/dress.svg',
    );

    await act(async () => answer());
    await vi.waitFor(() =>
      expect(pane()?.querySelector('img')?.getAttribute('src')).toBe('/img/blouses@2x'),
    );
    expect(button(app, 'Платья')?.querySelector('img')?.getAttribute('src')).toBe(
      '/catalog-icons/dress.svg',
    );
  });

  it('«Все товары» — список самой категории с её названием в заголовке [9464]', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}`, { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(button(app, CATALOG_TEXTS.allProducts)).not.toBeNull());
    await app.click(button(app, CATALOG_TEXTS.allProducts));
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}/${WOMEN}`);
    await vi.waitFor(() =>
      expect(app.pane('catalog')?.querySelector('h1')?.textContent).toBe('Женщинам'),
    );
    expect(requestsTo(app.requests, `/api/v1/categories/${WOMEN}/products`)).toEqual([
      { sort: 'new' },
    ]);
  });

  it('404 — «Раздел не найден»; сбой сети — строки из дерева остаются', async () => {
    const missing = uuid(999);
    const app = await renderApp(`/catalog/c/${missing}`, { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.categoryNotFound));
    unmountAll();

    const offline = await renderApp(`/catalog/c/${WOMEN}`, {
      boot: boot(),
      api: () => {
        throw new Error('network');
      },
    });
    await vi.waitFor(() => expect(offline.text()).toContain('Платья'));
    expect(offline.text()).not.toContain(STATE_TEXTS.loadError);
  });

  it('поиск на месте — выдача вместо списка, шапка с «назад» остаётся', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}?q=Штаны`, { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(FOUND[0]?.title));
    expect(button(app, CATALOG_TEXTS.allProducts)).toBeNull();
    expect(button(app, BACK_LABEL)).not.toBeNull();
  });
});

describe('список товаров [9300] и «Акции» [9318]', () => {
  it('подкатегория: заголовок из дерева, «Новинки» по умолчанию, карточки', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}`, {
      boot: boot(),
      api: catalogApi,
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(LIST[1]?.title));
    expect(app.pane('catalog')?.querySelector('h1')?.textContent).toBe('Блузки и рубашки');
    expect(requestsTo(app.requests, `/api/v1/categories/${BLOUSES}/products`)).toEqual([
      { sort: 'new' },
    ]);
    // Первые карточки грузят фото с приоритетом (§5.3), фото — <picture> AVIF → WebP.
    expect(app.pane('catalog')?.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
    expect(app.pane('catalog')?.querySelector('picture source')?.getAttribute('type')).toBe(
      'image/avif',
    );
  });

  it('сортировка: кнопка открывает шторку заменой адреса, выбор — ?sort= и новый запрос', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}`, {
      boot: boot(),
      api: catalogApi,
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(LIST[0]?.title));
    const historyLength = app.router.history.length;

    await app.click(button(app, SORT_TEXTS.label));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'sort' });
    expect(app.router.history.length).toBe(historyLength);
    await vi.waitFor(() => expect(document.body.textContent).toContain(SORT_TEXTS.title));
    const newest = document.body.querySelector<HTMLInputElement>('input[value="new"]');
    expect(newest?.checked).toBe(true);

    await app.click(document.body.querySelector('input[value="price_asc"]'));
    expect(app.router.state.location.search).toEqual({ sort: 'price_asc' });
    expect(app.router.history.length).toBe(historyLength);
    await vi.waitFor(() =>
      expect(requestsTo(app.requests, `/api/v1/categories/${BLOUSES}/products`)).toEqual([
        { sort: 'new' },
        { sort: 'price_asc' },
      ]),
    );
  });

  it('?sort= в адресе — сразу этот порядок; «Новинки» в адресе не пишутся', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}?sort=price_desc`, {
      boot: boot(),
      api: catalogApi,
    });
    await vi.waitFor(() =>
      expect(requestsTo(app.requests, `/api/v1/categories/${BLOUSES}/products`)).toEqual([
        { sort: 'price_desc' },
      ]),
    );
    await app.click(button(app, SORT_TEXTS.label));
    await app.click(document.body.querySelector('input[value="new"]'));
    expect(app.router.state.location.searchStr).toBe('');
  });

  it('подкатегория со старой категорией в пути — адрес меняется на её категорию', async () => {
    const app = await renderApp(`/catalog/c/${uuid(103)}/${BLOUSES}`, {
      boot: boot(),
      api: catalogApi,
    });
    await vi.waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}/${BLOUSES}`),
    );
    expect(app.pane('catalog')?.querySelector('h1')?.textContent).toBe('Блузки и рубашки');
  });

  it('товар со старой ценой вне «Акций» — только текущая цена (§19 п. 32)', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}`, {
      boot: boot(),
      api: (path, options) =>
        path.includes('/products')
          ? { items: PROMO, next_cursor: null }
          : catalogApi(path, options),
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(PROMO[0]?.title));
    expect(app.pane('catalog')?.textContent).toMatch(/999\s₽/);
    expect(app.pane('catalog')?.textContent).not.toContain('-33%');
    expect(app.pane('catalog')?.querySelector('s')).toBeNull();
  });

  it('пустая подкатегория — заглушка', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${DRESSES}`, {
      boot: boot(),
      api: (path, options) =>
        path.includes('/products') ? { items: [], next_cursor: null } : catalogApi(path, options),
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.categoryEmpty));
  });

  it('«Акции»: заголовок, товары со старой ценой, скидка, точки xs', async () => {
    const app = await renderApp('/home/promo', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.pane('home')?.textContent).toContain(PROMO[0]?.title));
    expect(app.pane('home')?.querySelector('h1')?.textContent).toBe(CATALOG_TEXTS.promo);
    expect(requestsTo(app.requests, '/api/v1/promo/products')).toEqual([{ sort: 'new' }]);
    expect(app.pane('home')?.textContent).toContain('-33%');
    expect(app.pane('home')?.querySelector('s')?.textContent).toMatch(/1\s500\s₽/);
    expect(app.pane('home')?.textContent).toContain(PRODUCT_TEXTS.hot);
    // Пилюля точек фото — вариант xs (§12.6), у кнопок шапки свой data-size.
    expect(app.pane('home')?.querySelector('[data-size="xs"]')).not.toBeNull();
    expect(app.pane('home')?.querySelector('[data-size="sm"]')).toBeNull();
  });

  it('«Горячие предложения» [9455]: заголовок, Hot у карточек, без старой цены; сортировка', async () => {
    const app = await renderApp('/home/hot', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.pane('home')?.textContent).toContain(PROMO[0]?.title));
    expect(app.pane('home')?.querySelector('h1')?.textContent).toBe(CATALOG_TEXTS.hot);
    expect(requestsTo(app.requests, '/api/v1/hot/list')).toEqual([{ sort: 'new' }]);
    expect(app.pane('home')?.textContent).toContain(PRODUCT_TEXTS.hot);
    // Старая цена и скидка — только в «Акциях» (§19 п. 32).
    expect(app.pane('home')?.querySelector('s')).toBeNull();
    expect(app.pane('home')?.textContent).not.toContain('-33%');

    await app.go('/home/hot?sort=price_asc');
    await vi.waitFor(() =>
      expect(requestsTo(app.requests, '/api/v1/hot/list')).toContainEqual({ sort: 'price_asc' }),
    );
  });
});

describe('«назад» на экране стека', () => {
  it('к предыдущему экрану таба — даже после переключения табов', async () => {
    const app = await renderApp('/catalog', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(button(app, WB_GUIDE_TEXTS.product.action)).not.toBeNull());
    await app.go(`/catalog/c/${WOMEN}`);
    await vi.waitFor(() => expect(button(app, 'Блузки и рубашки')).not.toBeNull());
    await app.click(button(app, 'Блузки и рубашки'));
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}/${BLOUSES}`);

    // Ушли на главную и вернулись: история — каталог, категория, список, главная, список.
    await app.tap('home');
    await app.tap('catalog');
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}/${BLOUSES}`);

    await app.click(button(app, BACK_LABEL));
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}`);
    expect(app.visible('catalog')).toBe(true);
    await app.click(button(app, BACK_LABEL));
    expect(app.router.state.location.pathname).toBe('/catalog');
  });

  it('двойное нажатие — один шаг назад', async () => {
    const app = await renderApp('/catalog', { boot: boot(), api: catalogApi });
    await app.go(`/catalog/c/${WOMEN}`);
    await app.go(`/catalog/c/${WOMEN}/${BLOUSES}`);
    await vi.waitFor(() => expect(button(app, BACK_LABEL)).not.toBeNull());
    const back = button(app, BACK_LABEL);
    await act(async () => {
      back?.click();
      back?.click();
    });
    await app.settle();
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}`));
  });

  it('открыли по ссылке — к родителю, заменой записи', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}`, {
      boot: boot(),
      api: catalogApi,
    });
    await vi.waitFor(() => expect(button(app, BACK_LABEL)).not.toBeNull());
    const historyLength = app.router.history.length;
    await app.click(button(app, BACK_LABEL));
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}`);
    expect(app.router.history.length).toBe(historyLength);
    await app.click(button(app, BACK_LABEL));
    expect(app.router.state.location.pathname).toBe('/catalog');
  });
});
