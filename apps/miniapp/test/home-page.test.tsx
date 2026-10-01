import type { FaqResponse } from '@tema/contracts';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import {
  HOME_TEXTS,
  NAV_LABELS,
  PRODUCT_TEXTS,
  STATE_TEXTS,
  SUPPLIERS_TEXTS,
} from '../src/texts.ts';
import { boot, product, supplier, TILES, uuid } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Главная (этапы 3.2, 6.5, PLAN §2.2): режимы по доступу [9294, 9326], блоки под карточкой —
// «ТОП товары недели» [9451], плитки, «ТОП поставщики недели» [9453], FAQ [9454]; поиск на
// месте [9319].

afterEach(unmountAll);

const HOT = [
  product(1, 'Костюм с объемными рукавами', 499_000, { is_hot: true }),
  product(2, 'Укороченное пальто', 690_000, { is_hot: true }),
];
const TOP = [
  supplier(1, 'К Б 2А-34 Женская одежда ISMAT'),
  supplier(2, 'MAZARINI К/Б 2А-34'),
  supplier(3, 'MARELLA КБ 2Г-11 САДОВОД'),
];
const FAQ: FaqResponse = {
  items: [
    {
      id: uuid(801),
      question: 'Как оформить заказ?',
      answer_blocks: [{ type: 'paragraph', text: 'Напрямую у поставщика.' }],
    },
  ],
};
const FOUND = [
  product(11, 'Брюки женские', 250_000),
  product(12, 'Штаны спортивные', 180_000, { old_price: 300_000, discount_percent: 40 }),
];

function catalogApi(path: string, _options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === '/api/v1/hot/products') return { items: HOT, next_cursor: null };
  if (url.pathname === '/api/v1/suppliers/top') return { items: TOP };
  if (url.pathname === '/api/v1/faq') return FAQ;
  if (url.pathname === '/api/v1/search') return { items: FOUND, next_cursor: null };
  if (url.pathname.startsWith('/api/v1/favorites/products/')) {
    return { products: 1, suppliers: 0, total: 1 };
  }
  throw new Error(`нет ответа для ${path}`);
}

const searchRequests = (requests: Array<{ path: string }>) =>
  requests
    .map(({ path }) => new URL(path, 'https://app.test'))
    .filter((url) => url.pathname === '/api/v1/search')
    .map((url) => url.searchParams.get('q'));

/** Ввод в поле как у пользователя: React слушает событие input. */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const heading = (app: Awaited<ReturnType<typeof renderApp>>, name: string) =>
  [...(app.pane('home')?.querySelectorAll('h2') ?? [])].find((h) => h.textContent === name) ?? null;

const TOP_PRODUCTS = `${HOME_TEXTS.topProducts.badge}${HOME_TEXTS.topProducts.title}`;
const TOP_SUPPLIERS = `${HOME_TEXTS.topSuppliers.badge}${HOME_TEXTS.topSuppliers.title}`;
const FAQ_BLOCK = `${HOME_TEXTS.faq.badge}${HOME_TEXTS.faq.title}`;

describe('главная: режимы по доступу', () => {
  it('есть доступ — «ВАЖНО!» и блоки: ТОП товары, плитки, три поставщика недели, FAQ', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'trial' }), api: catalogApi });
    await vi.waitFor(() => {
      expect(app.text()).toContain(TOP[2]?.name);
      expect(app.text()).toContain(HOT[0]?.title);
    });
    expect(app.text()).toContain(HOME_TEXTS.info.title);
    expect(app.text()).not.toContain(HOME_TEXTS.subscribe.title);
    // Порядок (решение заказчика 30.09.2026): ТОП товары → плитки → ТОП поставщики → FAQ.
    // Заголовок FAQ появляется раньше содержимого: FaqList загружается через React.lazy.
    await vi.waitFor(() => expect(app.text()).toContain(FAQ.items[0]?.question));
    const order = [
      heading(app, TOP_PRODUCTS),
      [...(app.pane('home')?.querySelectorAll('button') ?? [])].find(
        (b) => b.textContent === TILES[0]?.title,
      ),
      heading(app, TOP_SUPPLIERS),
      heading(app, FAQ_BLOCK),
    ];
    for (let k = 1; k < order.length; k += 1) {
      const prev = order[k - 1];
      const next = order[k];
      if (!prev || !next) throw new Error(`нет блока ${k}`);
      expect(prev.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Строки поставщиков — с доступом, заголовок не приглушён.
    expect(heading(app, TOP_SUPPLIERS)?.innerHTML).not.toContain('text-home-section-muted');
  });

  it('нет доступа — «Оформить подписку» и те же блоки; в «ТОП поставщиках» карточка подписки', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'inactive' }), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(HOT[0]?.title));
    expect(app.text()).toContain(HOME_TEXTS.subscribe.title);
    for (const tile of TILES) expect(app.text()).toContain(tile.title);
    expect(app.text()).not.toContain(HOME_TEXTS.info.title);
    expect(heading(app, TOP_SUPPLIERS)?.innerHTML).toContain('text-home-section-muted');
    expect(app.text()).toContain(SUPPLIERS_TEXTS.locked.title);
    expect(app.text()).not.toContain(TOP[0]?.name);
    // Список «ТОП поставщиков» без доступа не запрашивается: 402 ответил бы сервер.
    expect(app.requests.map(({ path }) => path)).not.toContain('/api/v1/suppliers/top');
    await vi.waitFor(() => expect(app.text()).toContain(FAQ.items[0]?.question));
  });

  it('шевроны: «ТОП товары» — «Горячие предложения», «ТОП поставщики» — «Поставщики»', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'trial' }), api: catalogApi });
    await vi.waitFor(() => expect(heading(app, TOP_SUPPLIERS)).not.toBeNull());
    await app.click(heading(app, TOP_PRODUCTS)?.querySelector('button') ?? null);
    expect(app.router.state.location.pathname).toBe('/home/hot');
    await act(() => app.router.history.back());
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe('/home'));
    await vi.waitFor(() => expect(heading(app, TOP_SUPPLIERS)).not.toBeNull());
    await app.click(heading(app, TOP_SUPPLIERS)?.querySelector('button') ?? null);
    expect(app.router.state.location.pathname).toBe('/home/suppliers');
  });

  it('карточка подписки в «ТОП поставщиках» открывает шторку оплаты', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'inactive' }), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(SUPPLIERS_TEXTS.locked.title));
    const buttons = [...app.container.querySelectorAll('button')].filter(
      (element) => element.textContent === SUPPLIERS_TEXTS.locked.action,
    );
    // Две кнопки «Оформить подписку»: в верхней карточке и в блоке поставщиков — берём вторую.
    await app.click(buttons.at(-1) ?? null);
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
  });

  it('402 на «ТОП поставщиков» (доступ кончился на сервере) — карточка подписки в блоке', async () => {
    const app = await renderApp('/home', {
      boot: boot({ access: 'trial' }),
      api: (path, options) => {
        if (path.startsWith('/api/v1/suppliers/top')) {
          throw new ApiError(402, 'payment_required', 'нет доступа');
        }
        return catalogApi(path, options);
      },
    });
    await vi.waitFor(() => expect(app.text()).toContain(SUPPLIERS_TEXTS.locked.title));
    expect(heading(app, TOP_SUPPLIERS)?.innerHTML).toContain('text-home-section-muted');
  });

  it('нет ТОП-товаров, ТОП-поставщиков и FAQ — блоков нет, плитки на месте', async () => {
    const app = await renderApp('/home', {
      boot: boot({ access: 'trial' }),
      api: (path, options) => {
        const url = new URL(path, 'https://app.test');
        if (url.pathname === '/api/v1/hot/products') return { items: [], next_cursor: null };
        if (url.pathname === '/api/v1/suppliers/top') return { items: [] };
        if (url.pathname === '/api/v1/faq') return { items: [] };
        return catalogApi(path, options);
      },
    });
    await vi.waitFor(() => expect(app.text()).toContain(TILES[0]?.title));
    await vi.waitFor(() => {
      for (const name of [TOP_PRODUCTS, TOP_SUPPLIERS, FAQ_BLOCK]) {
        expect(heading(app, name)).toBeNull();
      }
    });
    expect(app.requests.map(({ path }) => new URL(path, 'https://app.test').pathname)).toEqual(
      expect.arrayContaining(['/api/v1/hot/products', '/api/v1/suppliers/top', '/api/v1/faq']),
    );
  });

  it('доступ истёк, пока приложение открыто, — режим без доступа', async () => {
    const expired = boot({ access: 'trial' });
    expired.access.until = new Date(Date.now() - 1000).toISOString();
    const app = await renderApp('/home', { boot: expired, api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(HOME_TEXTS.subscribe.title));
  });

  it('«Оформить подписку» открывает шторку оплаты поверх главной (?sheet=payment)', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'inactive' }), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(HOME_TEXTS.subscribe.action));
    const button = [...app.container.querySelectorAll('button')].find(
      (element) => element.textContent === HOME_TEXTS.subscribe.action,
    );
    await app.click(button ?? null);
    expect(app.router.state.location.pathname).toBe('/home');
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
  });
});

describe('главная: поиск на месте [9319]', () => {
  it('?q= от 2 символов — выдача вместо карточек и плиток', async () => {
    const app = await renderApp('/home?q=Штаны', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(FOUND[1]?.title));
    expect(searchRequests(app.requests)).toEqual(['Штаны']);
    expect(app.text()).not.toContain(HOME_TEXTS.info.title);
    expect(app.text()).not.toContain(TILES[0]?.title);
    // Старая цена и скидка — только в «Акциях» (решение заказчика 30.09.2026, §19 п. 32).
    expect(app.text()).toMatch(/1\s800\s₽/);
    expect(app.text()).not.toMatch(/3\s000\s₽/);
    expect(app.text()).not.toContain('-40%');
  });

  it('пустая выдача — «Товары не найдены» [9461]', async () => {
    const app = await renderApp('/home?q=Штаны', {
      boot: boot(),
      api: (path, options) =>
        path.startsWith('/api/v1/search')
          ? { items: [], next_cursor: null }
          : catalogApi(path, options),
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.searchEmpty));
  });

  it.each([
    ['сбой сети или сервера', new Error('network'), STATE_TEXTS.loadError],
    [
      '401 и после повтора bootstrap',
      new ApiError(401, 'unauthorized', 'сессия'),
      STATE_TEXTS.sessionError,
    ],
  ])('%s — текст ошибки вместо выдачи', async (_case, error, text) => {
    const app = await renderApp('/home?q=Штаны', {
      boot: boot(),
      api: (path, options) => {
        if (path.startsWith('/api/v1/search')) throw error;
        return catalogApi(path, options);
      },
    });
    await vi.waitFor(() => expect(app.text()).toContain(text));
  });

  it('1 символ — ещё не поиск', async () => {
    const app = await renderApp('/home?q=Ш', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(HOME_TEXTS.info.title));
    expect(searchRequests(app.requests)).toEqual([]);
  });

  it('ввод уходит в ?q= с задержкой и без новой записи истории', async () => {
    const app = await renderApp('/home', { boot: boot(), api: catalogApi });
    const input = app.pane('home')?.querySelector('input');
    if (!input) throw new Error('нет поля поиска');
    const historyLength = app.router.history.length;
    type(input, 'Штаны');
    expect(app.router.state.location.search).not.toHaveProperty('q', 'Штаны');
    await vi.waitFor(() => expect(app.router.state.location.search).toMatchObject({ q: 'Штаны' }));
    await vi.waitFor(() => expect(app.text()).toContain(FOUND[0]?.title));
    expect(app.router.history.length).toBe(historyLength);
  });

  it('сердце: залито и +1 на бейдже нав-бара до ответа сервера, запрос PUT', async () => {
    // Ответ на PUT не приходит, пока тест не проверит сердце: оптимистично, а не по ответу.
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const app = await renderApp('/home?q=Штаны', {
      boot: boot(),
      api: (path, options) =>
        options.method === 'PUT'
          ? held.then(() => catalogApi(path, options))
          : catalogApi(path, options),
    });
    await vi.waitFor(() => expect(app.text()).toContain(FOUND[0]?.title));
    const heart = app
      .pane('home')
      ?.querySelector<HTMLButtonElement>(`button[aria-label="${PRODUCT_TEXTS.favorite}"]`);
    await app.click(heart ?? null);
    // Кэш React Query оповещает подписчиков через setTimeout(0) — ждём тик, но не ответ.
    await vi.waitFor(() => expect(heart?.getAttribute('aria-pressed')).toBe('true'));
    const badge = app.navButton('favorites').getAttribute('aria-describedby');
    expect(app.container.querySelector(`[id="${badge}"]`)?.textContent).toBe('1');
    answer();
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/products/${FOUND[0]?.id}`,
        method: 'PUT',
      }),
    );
  });

  it('цены — в валюте пользователя: KZT по курсу из bootstrap (§8.5)', async () => {
    const app = await renderApp('/home?q=Штаны', {
      boot: boot({ currency: 'KZT' }),
      api: catalogApi,
    });
    // 2 500 ₽ × 5,94 = 14 850 ₸.
    await vi.waitFor(() => expect(app.text()).toMatch(/14\s850\s₸/));
  });
});

describe('главная: переходы', () => {
  it.each([
    ['Новый Год', `/home/c/${uuid(103)}`],
    ['Акции', '/home/promo'],
    ['Поставщики', '/home/suppliers'],
  ])('плитка «%s» — в стек главной: %s', async (title, pathname) => {
    const app = await renderApp('/home', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(title));
    const tile = [...(app.pane('home')?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === title,
    );
    await app.click(tile ?? null);
    expect(app.router.state.location.pathname).toBe(pathname);
    expect(app.visible('home')).toBe(true);
  });

  it('сердце в синем хедере открывает таб «Избранное»', async () => {
    const app = await renderApp('/home', { boot: boot(), api: catalogApi });
    const heart = app
      .pane('home')
      ?.querySelector(`header button[aria-label="${HOME_TEXTS.favoritesLabel}"]`);
    await app.click(heart ?? null);
    expect(app.router.state.location.pathname).toBe('/favorites');
    expect(app.navButton('favorites').getAttribute('aria-current')).toBe('page');
    expect(NAV_LABELS.favorites).toBeTruthy();
  });

  it('карточка товара открывает товар в стеке главной', async () => {
    const app = await renderApp('/home?q=Штаны', { boot: boot(), api: catalogApi });
    await vi.waitFor(() => expect(app.text()).toContain(FOUND[0]?.title));
    const link = app.pane('home')?.querySelector(`a[href="/home/p/${FOUND[0]?.id}"]`);
    await app.click(link ?? null);
    expect(app.router.state.location.pathname).toBe(`/home/p/${FOUND[0]?.id}`);
  });
});
