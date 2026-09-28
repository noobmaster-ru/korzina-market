import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestOptions } from '../src/api/client.ts';
import { HOME_TEXTS, PAYWALL_TEXTS, PRODUCT_TEXTS } from '../src/texts.ts';
import { boot, photo, uuid } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Шторка оплаты (этап 3.8, решение 11; заглушка до этапа 5.5): `?sheet=payment` поверх любого
// экрана — «Оформить подписку» [9326] и закрытые разделы без доступа (402, §6.2).

afterEach(unmountAll);

const PRODUCT_ID = uuid(501);

function api(path: string, _options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === '/api/v1/hot/products') return { items: [], next_cursor: null };
  if (url.pathname === `/api/v1/products/${PRODUCT_ID}`) {
    return {
      id: PRODUCT_ID,
      title: 'Рубашка',
      description: null,
      price: 170_000,
      old_price: null,
      discount_percent: null,
      is_hot: false,
      images: [photo('g1')],
      supplier: { id: uuid(701), name: 'Поставщик' },
    };
  }
  throw new Error(`нет ответа для ${path}`);
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe('шторка оплаты', () => {
  it('«Оформить подписку» — тариф из данных старта: цена, период, способы оплаты', async () => {
    const app = await renderApp('/home', { boot: boot({ access: 'inactive' }), api });
    const subscribe = await vi.waitFor(() => {
      const button = [...app.container.querySelectorAll('button')].find(
        (element) => element.textContent === HOME_TEXTS.subscribe.action,
      );
      if (!button) throw new Error('нет кнопки');
      return button;
    });
    await app.click(subscribe);
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Подписка {BRAND}'));
    expect(dialog()?.textContent).toMatch(/499\s₽/);
    expect(dialog()?.textContent).toContain('/мес');
    expect(dialog()?.textContent).toContain(PAYWALL_TEXTS.card);
    expect(dialog()?.textContent).toContain(PAYWALL_TEXTS.stars(299));
  });

  it('Escape закрывает шторку: адрес экрана без ?sheet=, та же запись истории', async () => {
    const app = await renderApp('/home?sheet=payment', { boot: boot({ access: 'inactive' }), api });
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    const historyLength = app.router.history.length;
    await act(async () => {
      dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
    expect(app.router.state.location.pathname).toBe('/home');
    expect(app.router.history.length).toBe(historyLength);
  });

  it('способы — по флагам: только Stars', async () => {
    const data = boot({ access: 'inactive' });
    data.payments.methods = ['stars'];
    await renderApp('/home?sheet=payment', { boot: data, api });
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    expect(dialog()?.textContent).not.toContain(PAYWALL_TEXTS.card);
    expect(dialog()?.textContent).toContain(PAYWALL_TEXTS.stars(299));
  });

  it('товар без доступа: «Контакты поставщика» — шторка оплаты поверх товара', async () => {
    const app = await renderApp(`/catalog/p/${PRODUCT_ID}`, {
      boot: boot({ access: 'inactive' }),
      api,
    });
    const contacts = await vi.waitFor(() => {
      const button = [...app.container.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === PRODUCT_TEXTS.contacts,
      );
      if (!button) throw new Error('нет кнопки');
      return button;
    });
    await app.click(contacts);
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Подписка {BRAND}'));
    expect(app.router.state.location.pathname).toBe(`/catalog/p/${PRODUCT_ID}`);
  });
});
