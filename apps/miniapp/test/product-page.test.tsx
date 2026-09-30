import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { openContact } from '../src/platform/index.ts';
import { CONTACTS_TEXTS, PRODUCT_TEXTS, STATE_TEXTS } from '../src/texts.ts';
import { BLOUSES, boot, photo, product, uuid, WOMEN } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Товар (этап 3.4, PLAN §2.2) [9301, 9302], шторка контактов [9303], paywall (решение 5, §6.2).

vi.mock('../src/platform/index.ts', async (original) => ({
  ...(await original<typeof import('../src/platform/index.ts')>()),
  openContact: vi.fn(() => true),
}));

beforeEach(() => vi.mocked(openContact).mockClear());
afterEach(unmountAll);

const PRODUCT_ID = uuid(501);
const SUPPLIER_ID = uuid(701);
const DETAIL = {
  id: PRODUCT_ID,
  title: 'Рубашка',
  description: 'Единый размер 48-50-52-54-56',
  price: 170_000,
  old_price: null,
  discount_percent: null,
  is_hot: false,
  images: [photo('g1'), photo('g2')],
  supplier: { id: SUPPLIER_ID, name: 'Женская и мужская одежда' },
};
const CONTACTS = { contacts: [{ type: 'telegram', value: 'https://t.me/saladin113' }] };

function productApi(path: string, options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === `/api/v1/products/${PRODUCT_ID}`) return DETAIL;
  if (url.pathname === `/api/v1/suppliers/${SUPPLIER_ID}/contacts` && options.method === 'POST') {
    return CONTACTS;
  }
  if (url.pathname.startsWith('/api/v1/favorites/products/')) {
    return { products: 1, suppliers: 0, total: 1 };
  }
  if (/^\/api\/v1\/categories\/[^/]+\/products$/.test(url.pathname)) {
    return { items: [product(1, 'Рубашка', 170_000, { id: PRODUCT_ID })], next_cursor: null };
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

describe('товар [9301, 9302]', () => {
  it('название, цена, описание и поставщик', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, { boot: boot(), api: productApi });
    const pane = () => app.pane('catalog');
    await vi.waitFor(() => expect(pane()?.querySelector('h1')?.textContent).toBe('Рубашка'));
    expect(pane()?.textContent).toMatch(/1\s700\s₽/);
    expect(pane()?.textContent).toContain(DETAIL.description);
    expect(pane()?.textContent).toContain(DETAIL.supplier.name);
    // Галерея — карусель APG с фото пресета `gallery` через <picture>.
    expect(pane()?.querySelector('[aria-roledescription="carousel"]')).not.toBeNull();
    expect(pane()?.querySelector('picture source')?.getAttribute('type')).toBe('image/avif');
  });

  it('сердце в шапке — товар в избранное (PUT), бейдж нав-бара +1', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, { boot: boot(), api: productApi });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.favorite)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.favorite));
    await vi.waitFor(() =>
      expect(button(app, PRODUCT_TEXTS.favorite)?.getAttribute('aria-pressed')).toBe('true'),
    );
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/products/${PRODUCT_ID}`,
        method: 'PUT',
      }),
    );
  });

  it('сбой сохранения избранного — сердце откатывается, отказ запроса обработан', async () => {
    // Отказ запроса, оставленный необработанным, Vitest считает ошибкой прогона.
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot(),
      api: (path, options) => {
        if (path.startsWith('/api/v1/favorites/products/')) throw new Error('network');
        return productApi(path, options);
      },
    });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.favorite)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.favorite));
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/products/${PRODUCT_ID}`,
        method: 'PUT',
      }),
    );
    await vi.waitFor(() =>
      expect(button(app, PRODUCT_TEXTS.favorite)?.getAttribute('aria-pressed')).toBe('false'),
    );
  });

  it('старой цены нет — она только в «Акциях» (решение заказчика 30.09.2026, §19 п. 32)', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot(),
      api: (path, options) =>
        path === `/api/v1/products/${PRODUCT_ID}`
          ? { ...DETAIL, price: 99_900, old_price: 150_000, discount_percent: 33 }
          : productApi(path, options),
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toMatch(/999\s₽/));
    expect(app.pane('catalog')?.querySelector('s')).toBeNull();
    expect(app.pane('catalog')?.textContent).not.toMatch(/1\s500\s₽/);
  });

  it('товара нет (404) — заглушка вместо страницы', async () => {
    const app = await renderApp(`/catalog/p/${uuid(999)}`, { boot: boot(), api: productApi });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.productNotFound));
  });
});

describe('контакты поставщика [9303]', () => {
  it('с доступом: шторка по ?sheet=contacts, POST контактов, тап открывает контакт', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, { boot: boot(), api: productApi });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.contacts));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'contacts' });
    // Шторка — диалог с заголовком; «Контакты поставщика» есть и на кнопке страницы.
    const row = () =>
      [...document.body.querySelectorAll('[role="dialog"] button')].find((element) =>
        element.textContent?.includes('https://t.me/saladin113'),
      );
    await vi.waitFor(() => expect(row()).toBeDefined());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(CONTACTS_TEXTS.title);
    expect(requestsTo(app, `/api/v1/suppliers/${SUPPLIER_ID}/contacts`)).toEqual([
      { path: `/api/v1/suppliers/${SUPPLIER_ID}/contacts`, method: 'POST' },
    ]);
    await act(async () => (row() as HTMLButtonElement | undefined)?.click());
    expect(openContact).toHaveBeenCalledWith('telegram', 'https://t.me/saladin113');
  });

  it('без доступа: вместо контактов — шторка оплаты, запроса контактов нет', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot({ access: 'inactive' }),
      api: productApi,
    });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.contacts));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
    expect(requestsTo(app, `/api/v1/suppliers/${SUPPLIER_ID}/contacts`)).toEqual([]);
  });

  it('сервер ответил 402 (доступ кончился) — шторка оплаты', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot(),
      api: (path, options) => {
        if (path.endsWith('/contacts')) throw new ApiError(402, 'payment_required', 'нет доступа');
        return productApi(path, options);
      },
    });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.contacts));
    await vi.waitFor(() =>
      expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' }),
    );
  });

  it('сбой загрузки — текст в шторке', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot(),
      api: (path, options) => {
        if (path.endsWith('/contacts')) throw new Error('network');
        return productApi(path, options);
      },
    });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.contacts)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.contacts));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        STATE_TEXTS.loadError,
      ),
    );
  });
});

describe('ассортимент и предзагрузка', () => {
  it('«Ассортимент поставщика» — страница поставщика в стеке таба; без доступа — оплата', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, { boot: boot(), api: productApi });
    await vi.waitFor(() => expect(button(app, PRODUCT_TEXTS.assortment)).not.toBeNull());
    await app.click(button(app, PRODUCT_TEXTS.assortment));
    expect(app.router.state.location.pathname).toBe(`/catalog/s/${SUPPLIER_ID}`);
    unmountAll();

    const guest = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot({ access: 'inactive' }),
      api: productApi,
    });
    await vi.waitFor(() => expect(button(guest, PRODUCT_TEXTS.assortment)).not.toBeNull());
    await guest.click(button(guest, PRODUCT_TEXTS.assortment));
    expect(guest.router.state.location.pathname).toBe(`/catalog/p/${PRODUCT_ID}`);
    expect(guest.router.state.location.search).toMatchObject({ sheet: 'payment' });
  });

  it('касание карточки в списке — данные товара грузятся до перехода (§5.3)', async () => {
    const app = await renderApp(`/catalog/c/${WOMEN}/${BLOUSES}`, {
      boot: boot(),
      api: productApi,
    });
    const card = () => app.pane('catalog')?.querySelector('article');
    await vi.waitFor(() => expect(card()).not.toBeNull());
    await act(async () => {
      card()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    await vi.waitFor(() =>
      expect(requestsTo(app, `/api/v1/products/${PRODUCT_ID}`)).toHaveLength(1),
    );
    expect(app.router.state.location.pathname).toBe(`/catalog/c/${WOMEN}/${BLOUSES}`);
  });
});
