import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { openContact } from '../src/platform/index.ts';
import { CONTACTS_TEXTS, STATE_TEXTS, SUPPLIERS_TEXTS } from '../src/texts.ts';
import { boot, photo, product, supplier, uuid } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Страница поставщика (этап 3.5, PLAN §2.2) [9317]: шапка, действия, ассортимент, шторка
// контактов [9303], paywall (решение 5, §6.2: страница только с доступом).

vi.mock('../src/platform/index.ts', async (original) => ({
  ...(await original<typeof import('../src/platform/index.ts')>()),
  openContact: vi.fn(() => true),
}));

beforeEach(() => vi.mocked(openContact).mockClear());
afterEach(unmountAll);

const ISMAT = supplier(1, 'К Б 2А-34 Женская одежда ISMAT', {
  description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
  avatar: { ...photo('hero'), width: 143, height: 204 },
});
const PRODUCTS = [product(1, 'Детский костюм', 110_000), product(2, 'Костюм тройка', 230_000)];
const CONTACTS = { contacts: [{ type: 'telegram', value: 'https://t.me/ismat' }] };

function supplierApi(path: string, options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === `/api/v1/suppliers/${ISMAT.id}`) return ISMAT;
  if (url.pathname === `/api/v1/suppliers/${ISMAT.id}/products`) {
    return { items: PRODUCTS, next_cursor: null };
  }
  if (url.pathname === `/api/v1/suppliers/${ISMAT.id}/contacts` && options.method === 'POST') {
    return CONTACTS;
  }
  if (url.pathname.startsWith('/api/v1/favorites/suppliers/')) {
    return { products: 0, suppliers: options.method === 'PUT' ? 1 : 0, total: 1 };
  }
  throw new ApiError(404, 'not_found', `нет ${path}`);
}

type App = Awaited<ReturnType<typeof renderApp>>;

const button = (app: App, name: string) =>
  [...app.container.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) =>
      element.getAttribute('aria-label') === name || element.textContent?.trim() === name,
  ) ?? null;

const requestsTo = (app: App, pathname: string) =>
  app.requests.filter(({ path }) => new URL(path, 'https://app.test').pathname === pathname);

const URL_9317 = `/catalog/s/${ISMAT.id}`;

describe('страница поставщика [9317]', () => {
  it('шапка: имя, описание, портрет; действия; ассортимент — сетка карточек', async () => {
    const app = await renderApp(URL_9317, { boot: boot(), api: supplierApi });
    const pane = () => app.pane('catalog');
    await vi.waitFor(() => expect(pane()?.querySelector('h1')?.textContent).toBe(ISMAT.name));
    expect(pane()?.textContent).toContain(ISMAT.description);
    // Портрет `supplier-hero` — <picture>, ширина по пропорциям фото (§5.4): 68 × 143/204 + рамка.
    const portrait = pane()?.querySelector<HTMLElement>('[data-shape="portrait"]');
    expect(portrait?.querySelector('picture source')?.getAttribute('type')).toBe('image/avif');
    expect(Number.parseFloat(portrait?.style.width ?? '')).toBeCloseTo(49.67, 1);
    expect(button(app, SUPPLIERS_TEXTS.contacts)).not.toBeNull();
    expect(button(app, SUPPLIERS_TEXTS.favorite)?.getAttribute('aria-pressed')).toBe('false');
    await vi.waitFor(() => expect(pane()?.querySelectorAll('article')).toHaveLength(2));
    expect(pane()?.querySelector(`a[href="/catalog/p/${PRODUCTS[0]?.id}"]`)).not.toBeNull();
  });

  it('«Назад» без истории — к корню таба', async () => {
    const app = await renderApp(URL_9317, { boot: boot(), api: supplierApi });
    await vi.waitFor(() => expect(button(app, 'Назад')).not.toBeNull());
    await app.click(button(app, 'Назад'));
    expect(app.router.state.location.pathname).toBe('/catalog');
  });

  it('«Избранное» — поставщик в избранное (PUT), кнопка нажата', async () => {
    const app = await renderApp(URL_9317, { boot: boot(), api: supplierApi });
    await vi.waitFor(() => expect(button(app, SUPPLIERS_TEXTS.favorite)).not.toBeNull());
    await app.click(button(app, SUPPLIERS_TEXTS.favorite));
    await vi.waitFor(() =>
      expect(button(app, SUPPLIERS_TEXTS.favorite)?.getAttribute('aria-pressed')).toBe('true'),
    );
    expect(requestsTo(app, `/api/v1/favorites/suppliers/${ISMAT.id}`)).toEqual([
      { path: `/api/v1/favorites/suppliers/${ISMAT.id}`, method: 'PUT' },
    ]);
  });

  it('уже в избранном — «Избранное» нажата; повторное нажатие убирает (DELETE)', async () => {
    const app = await renderApp(URL_9317, {
      boot: boot({ favoriteSuppliers: [ISMAT.id] }),
      api: supplierApi,
    });
    await vi.waitFor(() =>
      expect(button(app, SUPPLIERS_TEXTS.favorite)?.getAttribute('aria-pressed')).toBe('true'),
    );
    await app.click(button(app, SUPPLIERS_TEXTS.favorite));
    await vi.waitFor(() =>
      expect(requestsTo(app, `/api/v1/favorites/suppliers/${ISMAT.id}`)).toEqual([
        { path: `/api/v1/favorites/suppliers/${ISMAT.id}`, method: 'DELETE' },
      ]),
    );
  });

  it('контакты: шторка по ?sheet=contacts, POST, тап открывает контакт', async () => {
    const app = await renderApp(URL_9317, { boot: boot(), api: supplierApi });
    await vi.waitFor(() => expect(button(app, SUPPLIERS_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, SUPPLIERS_TEXTS.contacts));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'contacts' });
    const row = () =>
      [...document.body.querySelectorAll('[role="dialog"] button')].find((element) =>
        element.textContent?.includes('https://t.me/ismat'),
      );
    await vi.waitFor(() => expect(row()).toBeDefined());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(CONTACTS_TEXTS.title);
    expect(dialog?.textContent).toContain(ISMAT.name);
    expect(requestsTo(app, `/api/v1/suppliers/${ISMAT.id}/contacts`)).toEqual([
      { path: `/api/v1/suppliers/${ISMAT.id}/contacts`, method: 'POST' },
    ]);
    await act(async () => (row() as HTMLButtonElement | undefined)?.click());
    expect(openContact).toHaveBeenCalledWith('telegram', 'https://t.me/ismat');
  });

  it('товаров нет — заглушка под действиями', async () => {
    const app = await renderApp(URL_9317, {
      boot: boot(),
      api: (path, options) =>
        path.endsWith('/products') ? { items: [], next_cursor: null } : supplierApi(path, options),
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.supplierProductsEmpty));
    expect(app.pane('catalog')?.querySelector('h1')?.textContent).toBe(ISMAT.name);
  });
});

describe('страница поставщика: нет поставщика и нет доступа', () => {
  it('поставщика нет (404) — заглушка, «Назад» на месте', async () => {
    const app = await renderApp(`/catalog/s/${uuid(799)}`, { boot: boot(), api: supplierApi });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.supplierNotFound));
    expect(button(app, 'Назад')).not.toBeNull();
    expect(button(app, SUPPLIERS_TEXTS.contacts)).toBeNull();
  });

  it('без доступа — «Назад» и карточка подписки, запросов нет; кнопка — оплата', async () => {
    // Холодный старт по ссылке: запросы страницы ждут данных старта, а они говорят «доступа нет».
    const app = await renderApp(URL_9317, { boot: boot({ access: 'inactive' }), api: supplierApi });
    await vi.waitFor(() => expect(app.text()).toContain(SUPPLIERS_TEXTS.locked.title));
    expect(button(app, 'Назад')).not.toBeNull();
    expect(button(app, SUPPLIERS_TEXTS.contacts)).toBeNull();
    expect(app.requests.filter(({ path }) => path.startsWith('/api/v1/suppliers'))).toEqual([]);
    await app.click(button(app, SUPPLIERS_TEXTS.locked.action));
    expect(app.router.state.location.pathname).toBe(URL_9317);
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
  });

  it('402 на страницу (доступ кончился после старта) — та же карточка подписки', async () => {
    const app = await renderApp(URL_9317, {
      boot: boot(),
      api: () => {
        throw new ApiError(402, 'payment_required', 'нет доступа');
      },
    });
    await vi.waitFor(() => expect(app.text()).toContain(SUPPLIERS_TEXTS.locked.title));
    expect(app.router.state.location.search).not.toHaveProperty('sheet');
  });

  it('402 на контакты (доступ кончился после старта) — шторка оплаты вместо контактов', async () => {
    const app = await renderApp(URL_9317, {
      boot: boot(),
      api: (path, options) => {
        if (path.endsWith('/contacts')) throw new ApiError(402, 'payment_required', 'нет доступа');
        return supplierApi(path, options);
      },
    });
    await vi.waitFor(() => expect(button(app, SUPPLIERS_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, SUPPLIERS_TEXTS.contacts));
    await vi.waitFor(() =>
      expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' }),
    );
  });
});
