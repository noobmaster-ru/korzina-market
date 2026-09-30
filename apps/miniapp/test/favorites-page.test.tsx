import type { ProductCardDto, SupplierDto } from '@tema/contracts';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import {
  FAVORITES_TEXTS,
  PRODUCT_TEXTS,
  SORT_TEXTS,
  STATE_TEXTS,
  SUPPLIERS_TEXTS,
} from '../src/texts.ts';
import { boot, product, supplier } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Избранное (этап 3.6, PLAN §2.2) [9295, 9321, 9322]: табы со счётчиками, «Найти в избранном»,
// сортировка товаров [9320], поставщики — только с доступом (решение 5, §6.2).

afterEach(unmountAll);

// Список поставщиков виртуализирован (suppliers/virtual-rows.tsx): в happy-dom у скролл-контейнера
// нет размера — даём ему кадр 390×719, как в test/suppliers-page.test.tsx. Шпионы — перед каждым
// тестом: конфиг снимает их сам (`restoreMocks`).
const FRAME = { offsetWidth: 390, offsetHeight: 719 } as const;
beforeEach(() => {
  for (const [name, size] of Object.entries(FRAME)) {
    vi.spyOn(HTMLElement.prototype, name as keyof typeof FRAME, 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.hasAttribute('data-tab-screen') ? size : 0;
    });
  }
});

const SUIT = product(1, 'Мужской спортивный костюм', 450_000);
const HOT_SUIT = product(2, 'Спортивный костюм FOMO', 49_900, { is_hot: true });
const ISMAT = supplier(1, 'К Б 2А-34 Женская одежда ISMAT', {
  description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
});
const MAZARINI = supplier(2, 'MAZARINI К/Б', { avatar: null });

/**
 * Сервер избранного: PUT и DELETE меняют набор, списки отдают его с поиском (подстрока, регистр
 * не важен), последние добавленные сначала («Новинки», §19 п. 47) или по цене. Поставщики без
 * доступа — 402.
 */
function favoritesServer({
  products = [] as ProductCardDto[],
  suppliers = [] as SupplierDto[],
  access = true,
} = {}) {
  const saved = {
    products: new Map(products.map((p) => [p.id, p])),
    suppliers: new Map(suppliers.map((s) => [s.id, s])),
  };
  const all = { products: [SUIT, HOT_SUIT], suppliers: [ISMAT, MAZARINI] };
  const counts = () => ({
    products: saved.products.size,
    suppliers: saved.suppliers.size,
    total: saved.products.size + saved.suppliers.size,
  });
  const matches = (text: string, q: string | null) =>
    q === null || text.toLowerCase().includes(q.toLowerCase());
  return (path: string, options: RequestOptions): unknown => {
    const url = new URL(path, 'https://app.test');
    const [, , , , kind, id] = url.pathname.split('/');
    if (kind === 'suppliers' && !access) {
      throw new ApiError(402, 'payment_required', 'нет доступа');
    }
    if (url.pathname === '/api/v1/favorites/products') {
      const q = url.searchParams.get('q');
      const items = [...saved.products.values()].reverse().filter((item) => matches(item.title, q));
      if (url.searchParams.get('sort') === 'price_asc') items.sort((a, b) => a.price - b.price);
      return { items, next_cursor: null };
    }
    if (url.pathname === '/api/v1/favorites/suppliers') {
      const q = url.searchParams.get('q');
      return {
        items: [...saved.suppliers.values()].reverse().filter((item) => matches(item.name, q)),
        next_cursor: null,
      };
    }
    if ((kind === 'products' || kind === 'suppliers') && id !== undefined) {
      const found = (all[kind] as Array<{ id: string }>).find((item) => item.id === id);
      const set = saved[kind] as Map<string, unknown>;
      if (options.method === 'PUT' && found) set.set(id, found);
      if (options.method === 'DELETE') set.delete(id);
      return counts();
    }
    // Страница поставщика [9317] — для перехода из списка.
    if (url.pathname === `/api/v1/suppliers/${ISMAT.id}`) return ISMAT;
    if (url.pathname === `/api/v1/suppliers/${ISMAT.id}/products`) {
      return { items: [], next_cursor: null };
    }
    throw new ApiError(404, 'not_found', `нет ${path}`);
  };
}

type App = Awaited<ReturnType<typeof renderApp>>;

const pane = (app: App) => app.pane('favorites');

const button = (app: App, name: string) =>
  [...(pane(app)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (element) =>
      element.getAttribute('aria-label') === name || element.textContent?.trim() === name,
  ) ?? null;

/**
 * Таб «Избранного» по подписи и счётчику: «Товары 2» — подпись «Товары», в счётчике «2» (у кнопки
 * это два соседних элемента, в `textContent` без пробела).
 */
const tab = (app: App, name: string) =>
  [...(pane(app)?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])].find(
    (element) => element.textContent === name.replace(' ', ''),
  ) ?? null;

const cards = (app: App) => [...(pane(app)?.querySelectorAll('article') ?? [])];
const heartOf = (card: Element | undefined) =>
  card?.querySelector<HTMLButtonElement>(`button[aria-label="${PRODUCT_TEXTS.favorite}"]`) ?? null;
/** Карточка товара по названию: порядок сетки задаёт сервер. */
const cardOf = (app: App, title: string) =>
  cards(app).find((card) => card.textContent?.includes(title));

/** Запросы списка: search-параметры по порядку. */
const listRequests = (app: App, kind: 'products' | 'suppliers') =>
  app.requests
    .filter(({ method }) => method === 'GET')
    .map(({ path }) => new URL(path, 'https://app.test'))
    .filter((url) => url.pathname === `/api/v1/favorites/${kind}`)
    .map((url) => Object.fromEntries(url.searchParams));

const badge = (app: App) => {
  const id = app.navButton('favorites').getAttribute('aria-describedby');
  return app.container.querySelector(`[id="${id}"]`)?.textContent;
};

/** Ввод в поле как у пользователя: React слушает событие input. */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('избранное: товары [9295, 9321]', () => {
  it('пусто по данным старта — сразу «В избранном пока пусто», без скелетонов [9295]', async () => {
    // Ответ списка не приходит: текст — по счётчику bootstrap, а не по ответу.
    const app = await renderApp('/favorites', {
      boot: boot(),
      api: () => new Promise(() => undefined),
    });
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain(FAVORITES_TEXTS.empty));
    expect(pane(app)?.querySelector('[aria-busy="true"]')).toBeNull();
    expect(tab(app, 'Товары 0')?.getAttribute('aria-selected')).toBe('true');
    expect(tab(app, 'Поставщики 0')).not.toBeNull();
    expect(button(app, SORT_TEXTS.label)).not.toBeNull();
    const input = pane(app)?.querySelector('input');
    expect(input?.placeholder).toBe(FAVORITES_TEXTS.searchPlaceholder);
    // Длиннее API не примет (400).
    expect(input?.maxLength).toBe(100);
  });

  it('список с сервера: сердца залиты, счётчики и бейдж — товары + поставщики [9321]', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id, HOT_SUIT.id], favoriteSuppliers: [ISMAT.id] }),
      api: favoritesServer({ products: [SUIT, HOT_SUIT], suppliers: [ISMAT] }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(2));
    for (const card of cards(app)) expect(heartOf(card)?.getAttribute('aria-pressed')).toBe('true');
    expect(pane(app)?.textContent).toContain(PRODUCT_TEXTS.hot);
    expect(tab(app, 'Товары 2')).not.toBeNull();
    expect(tab(app, 'Поставщики 1')).not.toBeNull();
    expect(badge(app)).toBe('3');
    expect(listRequests(app, 'products')).toEqual([{ sort: 'new' }]);
    expect(listRequests(app, 'suppliers')).toEqual([]);
  });

  it('карточка открывает товар в стеке таба: /favorites/p/:id', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id] }),
      api: favoritesServer({ products: [SUIT] }),
    });
    const link = () => pane(app)?.querySelector(`a[href="/favorites/p/${SUIT.id}"]`) ?? null;
    await vi.waitFor(() => expect(link()).not.toBeNull());
    // Экран товара не нужен: проверяем только адрес.
    await act(async () => (link() as HTMLElement).click());
    await vi.waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/favorites/p/${SUIT.id}`),
    );
  });

  it('«Найти в избранном»: ?q= с задержкой, запрос с q; пусто — «Товары не найдены»', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id, HOT_SUIT.id] }),
      api: favoritesServer({ products: [SUIT, HOT_SUIT] }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(2));
    const input = pane(app)?.querySelector('input');
    if (!input) throw new Error('нет поля поиска');
    type(input, ' FOMO ');
    await vi.waitFor(() => expect(app.router.state.location.search).toMatchObject({ q: ' FOMO ' }));
    // Пробелы по краям в запрос не уходят.
    await vi.waitFor(() =>
      expect(listRequests(app, 'products')).toContainEqual({ q: 'FOMO', sort: 'new' }),
    );
    await vi.waitFor(() => expect(cards(app)).toHaveLength(1));
    expect(pane(app)?.textContent).toContain(HOT_SUIT.title);

    type(input, 'пальто');
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain(STATE_TEXTS.searchEmpty));
    expect(cards(app)).toHaveLength(0);
  });

  it('сортировка: шторка ?sheet=sort заменой адреса, «Дешевле» — ?sort= и новый запрос', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id, HOT_SUIT.id] }),
      api: favoritesServer({ products: [SUIT, HOT_SUIT] }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(2));
    const historyLength = app.router.history.length;
    await app.click(button(app, SORT_TEXTS.label));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'sort' });
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(SORT_TEXTS.title),
    );
    await app.click(document.body.querySelector('input[value="price_asc"]'));
    expect(app.router.state.location.search).toEqual({ sort: 'price_asc' });
    expect(app.router.history.length).toBe(historyLength);
    await vi.waitFor(() =>
      expect(listRequests(app, 'products')).toEqual([{ sort: 'new' }, { sort: 'price_asc' }]),
    );
    // Дешевле — сначала 499 ₽.
    await vi.waitFor(() => expect(cards(app)[0]?.textContent).toContain(HOT_SUIT.title));
  });
});

describe('снятое сердце [9321]', () => {
  it('карточка остаётся с пустым сердцем, счётчики −1, DELETE; список не перечитывается', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id, HOT_SUIT.id] }),
      api: favoritesServer({ products: [SUIT, HOT_SUIT] }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(2));
    await app.click(heartOf(cardOf(app, SUIT.title)));
    await vi.waitFor(() =>
      expect(heartOf(cardOf(app, SUIT.title))?.getAttribute('aria-pressed')).toBe('false'),
    );
    expect(cards(app)).toHaveLength(2);
    expect(tab(app, 'Товары 1')).not.toBeNull();
    // Бейдж — в каркасе: React Query может оповестить его на тик позже экрана.
    await vi.waitFor(() => expect(badge(app)).toBe('1'));
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/products/${SUIT.id}`,
        method: 'DELETE',
      }),
    );
    // Ответ пришёл, а открытый список на месте: сетка не сдвигается под пальцем.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(listRequests(app, 'products')).toHaveLength(1);
    expect(cards(app)).toHaveLength(2);

    // Передумал — сердце снова залито, карточка там же.
    await app.click(heartOf(cardOf(app, SUIT.title)));
    await vi.waitFor(() =>
      expect(heartOf(cardOf(app, SUIT.title))?.getAttribute('aria-pressed')).toBe('true'),
    );
    expect(tab(app, 'Товары 2')).not.toBeNull();
  });

  it('возврат на таб — снятой карточки нет сразу, до ответа; список перечитан', async () => {
    let hold = false;
    const server = favoritesServer({ products: [SUIT, HOT_SUIT] });
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id, HOT_SUIT.id] }),
      // Повторный запрос списка не отвечает: проверяем экран до ответа.
      api: (path, options) =>
        hold && path.startsWith('/api/v1/favorites/products?')
          ? new Promise(() => undefined)
          : server(path, options),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(2));
    await app.click(heartOf(cardOf(app, SUIT.title)));
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/products/${SUIT.id}`,
        method: 'DELETE',
      }),
    );
    hold = true;
    await app.tap('catalog');
    await app.tap('favorites');
    await vi.waitFor(() => expect(listRequests(app, 'products')).toHaveLength(2));
    expect(cards(app)).toHaveLength(1);
    expect(pane(app)?.textContent).toContain(HOT_SUIT.title);
    expect(pane(app)?.textContent).not.toContain(SUIT.title);
  });
});

describe('избранное: поставщики [9322]', () => {
  it('таб «Поставщики» — ?kind=suppliers заменой адреса, без сортировки, строки с сердцами', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ favorites: [SUIT.id], favoriteSuppliers: [ISMAT.id, MAZARINI.id] }),
      api: favoritesServer({ products: [SUIT], suppliers: [ISMAT, MAZARINI] }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(1));
    const historyLength = app.router.history.length;
    await app.click(tab(app, 'Поставщики 2'));
    expect(app.router.state.location.search).toEqual({ kind: 'suppliers' });
    expect(app.router.history.length).toBe(historyLength);
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain(ISMAT.name));
    expect(pane(app)?.textContent).toContain(ISMAT.description);
    expect(pane(app)?.textContent).toContain(MAZARINI.name);
    expect(button(app, SORT_TEXTS.label)).toBeNull();
    const hearts = pane(app)?.querySelectorAll(
      `li button[aria-label="${SUPPLIERS_TEXTS.favoriteLabel}"][aria-pressed="true"]`,
    );
    expect(hearts).toHaveLength(2);
    expect(listRequests(app, 'suppliers')).toEqual([{}]);

    // Обратно на «Товары» — параметра нет, список товаров из кэша.
    await app.click(tab(app, 'Товары 1'));
    expect(app.router.state.location.searchStr).toBe('');
    expect(cards(app)).toHaveLength(1);
  });

  it('строка → /favorites/s/:id; «назад» — снова таб «Поставщики»', async () => {
    const app = await renderApp('/favorites?kind=suppliers', {
      boot: boot({ favoriteSuppliers: [ISMAT.id] }),
      api: favoritesServer({ suppliers: [ISMAT] }),
    });
    const row = () =>
      [...(pane(app)?.querySelectorAll<HTMLButtonElement>('li button') ?? [])].find((element) =>
        element.textContent?.startsWith(ISMAT.name),
      ) ?? null;
    await vi.waitFor(() => expect(row()).not.toBeNull());
    await app.click(row());
    expect(app.router.state.location.pathname).toBe(`/favorites/s/${ISMAT.id}`);
    await vi.waitFor(() => expect(pane(app)?.querySelector('h1')?.textContent).toBe(ISMAT.name));
    await app.click(button(app, 'Назад'));
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe('/favorites'));
    expect(app.router.state.location.search).toEqual({ kind: 'suppliers' });
    await vi.waitFor(() => expect(row()).not.toBeNull());
    expect(tab(app, 'Поставщики 1')?.getAttribute('aria-selected')).toBe('true');
  });

  it('поиск — в выбранном табе: ?q= уходит в запрос поставщиков', async () => {
    const app = await renderApp('/favorites?kind=suppliers&q=maz', {
      boot: boot({ favoriteSuppliers: [ISMAT.id, MAZARINI.id] }),
      api: favoritesServer({ suppliers: [ISMAT, MAZARINI] }),
    });
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain(MAZARINI.name));
    expect(pane(app)?.textContent).not.toContain(ISMAT.name);
    expect(listRequests(app, 'suppliers')).toEqual([{ q: 'maz' }]);
  });

  it('поиск у поставщиков без результатов — своя заглушка, не «Товары не найдены»', async () => {
    const app = await renderApp('/favorites?kind=suppliers&q=пальто', {
      boot: boot({ favoriteSuppliers: [ISMAT.id, MAZARINI.id] }),
      api: favoritesServer({ suppliers: [ISMAT, MAZARINI] }),
    });
    await vi.waitFor(() =>
      expect(pane(app)?.textContent).toContain(STATE_TEXTS.suppliersSearchEmpty),
    );
    expect(pane(app)?.textContent).not.toContain(STATE_TEXTS.searchEmpty);
  });

  it('снятое сердце поставщика — строка на месте, DELETE, счётчик −1', async () => {
    const app = await renderApp('/favorites?kind=suppliers', {
      boot: boot({ favoriteSuppliers: [ISMAT.id, MAZARINI.id] }),
      api: favoritesServer({ suppliers: [ISMAT, MAZARINI] }),
    });
    // Сердце в строке ISMAT: порядок строк задаёт сервер.
    const heart = () =>
      [...(pane(app)?.querySelectorAll('li') ?? [])]
        .find((row) => row.textContent?.includes(ISMAT.name))
        ?.querySelector<HTMLButtonElement>(
          `button[aria-label="${SUPPLIERS_TEXTS.favoriteLabel}"]`,
        ) ?? null;
    await vi.waitFor(() => expect(heart()).not.toBeNull());
    await app.click(heart());
    await vi.waitFor(() => expect(heart()?.getAttribute('aria-pressed')).toBe('false'));
    expect(pane(app)?.textContent).toContain(ISMAT.name);
    expect(tab(app, 'Поставщики 1')).not.toBeNull();
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/suppliers/${ISMAT.id}`,
        method: 'DELETE',
      }),
    );
  });
});

describe('избранное без доступа (решение 5)', () => {
  it('товары — работают; «Поставщики» — карточка подписки без запроса, кнопка — оплата', async () => {
    const app = await renderApp('/favorites', {
      boot: boot({ access: 'inactive', favorites: [SUIT.id] }),
      api: favoritesServer({ products: [SUIT], access: false }),
    });
    await vi.waitFor(() => expect(cards(app)).toHaveLength(1));
    // Без доступа сервер поставщиков не отдаёт ни в каком виде: счётчик 0 (§6.2).
    expect(tab(app, 'Поставщики 0')).not.toBeNull();

    await app.click(tab(app, 'Поставщики 0'));
    await vi.waitFor(() =>
      expect(pane(app)?.querySelector('h2')?.textContent).toBe(SUPPLIERS_TEXTS.locked.title),
    );
    expect(pane(app)?.textContent).not.toContain(FAVORITES_TEXTS.empty);
    expect(listRequests(app, 'suppliers')).toEqual([]);
    await app.click(button(app, SUPPLIERS_TEXTS.locked.action));
    expect(app.router.state.location.search).toMatchObject({ kind: 'suppliers', sheet: 'payment' });
  });

  it('доступ кончился после старта — 402 на список поставщиков, карточка подписки', async () => {
    const app = await renderApp('/favorites?kind=suppliers', {
      boot: boot({ favoriteSuppliers: [ISMAT.id] }),
      api: favoritesServer({ suppliers: [ISMAT], access: false }),
    });
    await vi.waitFor(() =>
      expect(pane(app)?.querySelector('h2')?.textContent).toBe(SUPPLIERS_TEXTS.locked.title),
    );
    expect(listRequests(app, 'suppliers')).toEqual([{}]);
  });
});

it('список не загрузился — текст ошибки вместо сетки', async () => {
  const app = await renderApp('/favorites', {
    boot: boot({ favorites: [SUIT.id] }),
    api: () => {
      throw new ApiError(503, undefined, 'недоступен');
    },
  });
  await vi.waitFor(() => expect(pane(app)?.textContent).toContain(STATE_TEXTS.loadError));
  expect(cards(app)).toHaveLength(0);
});
