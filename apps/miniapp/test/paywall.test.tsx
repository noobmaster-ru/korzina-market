import { type BootstrapResponse, CHECKOUT_CONSENT_TEXTS } from '@tema/contracts';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { onAppResume, openInvoice, openLink } from '../src/platform/index.ts';
import { legalUrl } from '../src/shell/legal-links.ts';
import { HOME_TEXTS, PAYWALL_TEXTS, PRODUCT_TEXTS } from '../src/texts.ts';
import { boot, photo, uuid } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Шторка оплаты (PLAN §6.2 «Шторка оплаты», решение 11; этапы 3.8, 5.5): `?sheet=payment` поверх
// любого экрана — «Оформить подписку» [9326] и закрытые разделы без доступа (402, §6.2). Карта —
// форма для чека и ссылка редиректора через `openLink`, Stars — счёт и окно оплаты. Клиент
// Telegram подменён: ссылки, окно счёта и возврат в приложение — шпионы.

const resume = vi.hoisted(() => ({ listeners: new Set<() => void>() }));

vi.mock('../src/platform/index.ts', async (original) => ({
  ...(await original<typeof import('../src/platform/index.ts')>()),
  openLink: vi.fn(() => true),
  openInvoice: vi.fn(async () => 'cancelled'),
  onAppResume: vi.fn((listener: () => void) => {
    resume.listeners.add(listener);
    return () => resume.listeners.delete(listener);
  }),
}));

beforeEach(() => {
  vi.mocked(openLink).mockClear();
  vi.mocked(openInvoice).mockClear();
  vi.mocked(onAppResume).mockClear();
});

afterEach(unmountAll);

/** Вернулись в приложение (из браузера после оплаты картой). */
const returnToApp = () =>
  act(async () => {
    for (const listener of resume.listeners) listener();
  });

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
const methodButton = (method: 'card' | 'stars') =>
  dialog()?.querySelector<HTMLButtonElement>(`[data-method="${method}"]`) ?? null;
const field = (name: string) =>
  dialog()?.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? null;

/** Ввод в поле как у пользователя: React слушает событие input. */
function type(input: HTMLInputElement | null, value: string) {
  if (input === null) throw new Error('нет поля');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const LINK = '/pay/checkout?t=tok-1';
const INVOICE = 'https://t.me/$StarsInvoice';

interface BillingCall {
  readonly path: string;
  readonly method: string;
  readonly body: unknown;
}

/** API оплаты поверх `api`: ответы по умолчанию — «ссылка готова», «счёт выписан». */
function billing(
  overrides: {
    checkout?: () => unknown;
    checkoutData?: (body: unknown) => unknown;
    stars?: () => unknown;
  } = {},
) {
  const calls: BillingCall[] = [];
  const handler = (path: string, options: RequestOptions) => {
    if (path.startsWith('/api/v1/billing/')) {
      calls.push({ path, method: options.method ?? 'GET', body: options.body });
    }
    switch (path) {
      case '/api/v1/billing/checkout':
        return (
          overrides.checkout?.() ?? {
            status: 'ready',
            url: LINK,
            expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
          }
        );
      case '/api/v1/billing/checkout-data':
        return (
          overrides.checkoutData?.(options.body) ?? {
            ...boot().payments,
            email_form_required: false,
          }
        );
      case '/api/v1/billing/stars/invoice':
        return overrides.stars?.() ?? { status: 'ready', url: INVOICE };
      default:
        return api(path, options);
    }
  };
  const paths = () => calls.map((call) => `${call.method} ${call.path}`);
  return { handler, calls, paths };
}

/** Без доступа; данные для чека уже есть — формы нет. */
function readyToPay(): BootstrapResponse {
  const data: BootstrapResponse = boot({ access: 'inactive' });
  data.payments.email_form_required = false;
  return data;
}

/** Уведомление об исходе (Toast — портал в body). */
const notice = () => document.querySelector<HTMLElement>('[role="status"]')?.textContent ?? '';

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
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Подписка ТЕМА'));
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
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Подписка ТЕМА'));
    expect(app.router.state.location.pathname).toBe(`/catalog/p/${PRODUCT_ID}`);
  });
});

describe('оплата картой (§8.3 п. 1, 3)', () => {
  it('данные для чека есть: ссылка берётся заранее, тап открывает её синхронно; возврат в приложение — bootstrap', async () => {
    const api = billing();
    const app = await renderApp('/home?sheet=payment', { boot: readyToPay(), api: api.handler });
    await vi.waitFor(() =>
      expect(app.queryClient.getQueryData(['billing', 'checkout'])).toMatchObject({
        status: 'ready',
      }),
    );
    expect(field('email')).toBeNull();
    await act(async () => methodButton('card')?.click());
    // Синхронно в обработчике тапа, абсолютным адресом, без второго запроса (§5.2).
    expect(openLink).toHaveBeenCalledWith(new URL(LINK, window.location.origin).href);
    expect(api.paths()).toEqual(['POST /api/v1/billing/checkout']);

    // Вернулись из браузера: доступ по повторному bootstrap; оплачено — шторка закрывается.
    const paid = boot({ access: 'paid' });
    vi.mocked(app.api.bootstrap).mockResolvedValue(paid);
    const before = vi.mocked(app.api.bootstrap).mock.calls.length;
    await returnToApp();
    await vi.waitFor(() =>
      expect(vi.mocked(app.api.bootstrap).mock.calls.length).toBeGreaterThan(before),
    );
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
  });

  it('без оплаты возврат в приложение bootstrap не трогает', async () => {
    const app = await renderApp('/home?sheet=payment', {
      boot: readyToPay(),
      api: billing().handler,
    });
    const before = vi.mocked(app.api.bootstrap).mock.calls.length;
    await returnToApp();
    expect(vi.mocked(app.api.bootstrap).mock.calls.length).toBe(before);
  });

  it('нет данных для чека: форма email и согласий; без галочек нельзя, неверный email — без запроса; отправка — согласия, ссылка, openLink', async () => {
    const api = billing();
    const app = await renderApp('/home?sheet=payment', {
      boot: boot({ access: 'inactive' }),
      api: api.handler,
    });
    await vi.waitFor(() => expect(field('email')).not.toBeNull());
    // Пока нужна форма, ссылку заранее не берём: без согласий её не дадут.
    expect(api.calls).toEqual([]);
    expect(methodButton('card')?.disabled).toBe(true);
    await act(async () => field('offer')?.click());
    expect(methodButton('card')?.disabled).toBe(true);
    await act(async () => field('privacy')?.click());
    expect(methodButton('card')?.disabled).toBe(false);

    type(field('email'), 'ivan@');
    await act(async () => methodButton('card')?.click());
    expect(dialog()?.textContent).toContain(PAYWALL_TEXTS.email.invalid);
    expect(api.calls).toEqual([]);

    type(field('email'), ' Buyer@Example.com ');
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(openLink).toHaveBeenCalledTimes(1));
    expect(api.calls[0]).toEqual({
      path: '/api/v1/billing/checkout-data',
      method: 'POST',
      body: { email: 'Buyer@Example.com', accept_offer_autopay: true, accept_pd_processing: true },
    });
    expect(api.paths()).toContain('POST /api/v1/billing/checkout');
    expect(openLink).toHaveBeenCalledWith(new URL(LINK, window.location.origin).href);
    // Данные шторки — из ответа: форма больше не нужна.
    await vi.waitFor(() => expect(field('email')).toBeNull());
    expect(
      app.queryClient.getQueryData<{ payments: { email_form_required: boolean } }>(['bootstrap'])
        ?.payments.email_form_required,
    ).toBe(false);
  });

  it('API не принял email (400) — ошибка у поля; сбой — уведомление', async () => {
    let fail: 'bad' | 'down' = 'bad';
    const api = billing({
      checkoutData: () => {
        throw fail === 'bad'
          ? new ApiError(400, 'bad_request', 'email')
          : new ApiError(500, 'internal', 'down');
      },
    });
    await renderApp('/home?sheet=payment', {
      boot: boot({ access: 'inactive' }),
      api: api.handler,
    });
    await vi.waitFor(() => expect(field('email')).not.toBeNull());
    await act(async () => field('offer')?.click());
    await act(async () => field('privacy')?.click());
    type(field('email'), 'buyer@example.com');
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(PAYWALL_TEXTS.email.invalid));
    fail = 'down';
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(notice()).toContain(PAYWALL_TEXTS.notices.failed));
    expect(openLink).not.toHaveBeenCalled();
  });

  it('ссылку не дали: оплата картой выключена — уведомление; подписка уже есть — уведомление и bootstrap; нужна форма — форма', async () => {
    let answer: unknown = { status: 'unavailable' };
    const api = billing({ checkout: () => answer });
    const app = await renderApp('/home?sheet=payment', { boot: readyToPay(), api: api.handler });
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(notice()).toContain(PAYWALL_TEXTS.notices.cardUnavailable));

    answer = { status: 'already_subscribed' };
    const before = vi.mocked(app.api.bootstrap).mock.calls.length;
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(notice()).toContain(PAYWALL_TEXTS.notices.alreadySubscribed));
    await vi.waitFor(() =>
      expect(vi.mocked(app.api.bootstrap).mock.calls.length).toBeGreaterThan(before),
    );

    answer = { status: 'form_required' };
    await act(async () => methodButton('card')?.click());
    await vi.waitFor(() => expect(field('email')).not.toBeNull());
    expect(openLink).not.toHaveBeenCalled();
  });
});

describe('оплата звёздами (§8.4 п. 1)', () => {
  it('счёт и окно оплаты; оплачено — bootstrap, пока не появится доступ; шторка закрывается', async () => {
    vi.mocked(openInvoice).mockResolvedValueOnce('paid');
    const api = billing();
    const app = await renderApp('/home?sheet=payment', {
      boot: boot({ access: 'inactive' }),
      api: api.handler,
    });
    await vi.waitFor(() => expect(methodButton('stars')).not.toBeNull());
    vi.mocked(app.api.bootstrap).mockResolvedValue(boot({ access: 'paid' }));
    await act(async () => methodButton('stars')?.click());
    await vi.waitFor(() => expect(openInvoice).toHaveBeenCalledWith(INVOICE));
    expect(api.paths()).toEqual(['POST /api/v1/billing/stars/invoice']);
    // Worker применяет оплату за секунды — первый повтор bootstrap через 2 с.
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''), {
      timeout: 4000,
    });
    expect(notice()).toBe('');
  });

  it('окно закрыли — ничего; не прошла или клиент не умеет — уведомление; звёзды выключены — уведомление', async () => {
    let answer: unknown = { status: 'ready', url: INVOICE };
    const api = billing({ stars: () => answer });
    await renderApp('/home?sheet=payment', {
      boot: boot({ access: 'inactive' }),
      api: api.handler,
    });
    await vi.waitFor(() => expect(methodButton('stars')).not.toBeNull());

    await act(async () => methodButton('stars')?.click());
    await vi.waitFor(() => expect(openInvoice).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(methodButton('stars')?.disabled).toBe(false));
    expect(notice()).toBe('');

    vi.mocked(openInvoice).mockResolvedValueOnce('failed');
    await act(async () => methodButton('stars')?.click());
    await vi.waitFor(() => expect(notice()).toContain(PAYWALL_TEXTS.notices.starsFailed));

    answer = { status: 'unavailable' };
    await act(async () => methodButton('stars')?.click());
    await vi.waitFor(() => expect(notice()).toContain(PAYWALL_TEXTS.notices.starsUnavailable));
    expect(openInvoice).toHaveBeenCalledTimes(2);
  });
});

describe('документы (§8.3 п. 1, [закон])', () => {
  it('подписи галочек — слово в слово те, чей sha256 API пишет в consents', async () => {
    const { offer, privacy } = PAYWALL_TEXTS.consents;
    expect(`${offer.text} ${offer.link}${offer.after}`).toBe(CHECKOUT_CONSENT_TEXTS.offer_autopay);
    expect(`${privacy.text} ${privacy.link}`).toBe(CHECKOUT_CONSENT_TEXTS.pd_processing);
    await renderApp('/home?sheet=payment', {
      boot: boot({ access: 'inactive' }),
      api: billing().handler,
    });
    await vi.waitFor(() => expect(field('email')).not.toBeNull());
    const labels = [...(dialog()?.querySelectorAll('label') ?? [])].map((label) =>
      label.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(labels).toContain(CHECKOUT_CONSENT_TEXTS.offer_autopay);
    expect(labels).toContain(CHECKOUT_CONSENT_TEXTS.pd_processing);
  });

  it('оферта и политика — на лендинге (<APP_DOMAIN>), открываются во внешнем браузере', async () => {
    expect(legalUrl('offer', { protocol: 'https:', host: 'app.staging.seller-watcher.ru' })).toBe(
      'https://staging.seller-watcher.ru/offer',
    );
    expect(legalUrl('privacy', { protocol: 'https:', host: 'app.seller-watcher.ru' })).toBe(
      'https://seller-watcher.ru/privacy',
    );
    await renderApp('/home?sheet=payment', { boot: readyToPay(), api: billing().handler });
    const link = await vi.waitFor(() => {
      const anchor = [...(dialog()?.querySelectorAll('a') ?? [])].find(
        (element) => element.textContent === PAYWALL_TEXTS.noteLink,
      );
      if (!anchor) throw new Error('нет ссылки на оферту');
      return anchor;
    });
    await act(async () => link.click());
    expect(openLink).toHaveBeenCalledWith(legalUrl('offer'));
  });
});
