import { AUTORENEW_CONSENT_TEXT, type BillingStatusDto } from '@tema/contracts';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { billingQueryKey } from '../src/api/billing.ts';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { formatDate, formatDays } from '../src/profile/billing-view.ts';
import { SETTINGS_TEXTS } from '../src/texts.ts';
import { boot } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// «Настройки» (PLAN §8.1, §6.2 `/v1/billing`; этапы 5.6, 6.2) [9305, 9327, 9440–9444]: статус
// подписки по состояниям и «Отменить подписку» — шторка «Уверены, что хотите уйти?» [9441], отказ
// по 376-ФЗ и итог «Автопродление отключено» [9443].

afterEach(unmountAll);

const T = SETTINGS_TEXTS;
const PLAN = {
  title: 'Подписка Корзина',
  period_label: '/мес',
  price_rub: 49_900,
  price_xtr: 299,
  period_days: 30,
  trial_days: 0,
};
/** 26.10.2026 02:29 UTC = 05:29 МСК — «26 октября 2026». */
const SUB_ID = '0190aaaa-0000-7000-8000-000000000001';
const DOC_ID = '0190aaaa-0000-7000-8000-000000000002';
const UNTIL = '2026-10-26T02:29:00.000Z';

function status(values: Partial<BillingStatusDto> = {}): BillingStatusDto {
  return {
    plan: PLAN,
    status: 'paid',
    access_until: UNTIL,
    days_left: 29,
    auto_renew: true,
    next_charge_at: UNTIL,
    next_charge_amount: { amount: 49_900, currency: 'RUB' },
    subscription_id: SUB_ID,
    can_enable_autorenew: false,
    renewal_terms: null,
    provider: 'yookassa',
    card: { last4: '4477', type: 'MasterCard' },
    ...values,
  };
}

/** Ответы API «Настроек»: статус и отмена автопродления; тела POST — в `posts`. */
function billingApi(
  initial: BillingStatusDto,
  options: { cancel?: () => BillingStatusDto; enable?: () => BillingStatusDto } = {},
) {
  const posts: unknown[] = [];
  let current = initial;
  const handler = (path: string, request: RequestOptions) => {
    if (path === '/api/v1/billing') return current;
    if (path === '/api/v1/billing/autorenew' && request.method === 'POST') {
      posts.push(request.body);
      if ((request.body as { enabled: boolean }).enabled) {
        current = options.enable?.() ?? {
          ...current,
          auto_renew: true,
          can_enable_autorenew: false,
          renewal_terms: null,
          next_charge_at: UNTIL,
          next_charge_amount: { amount: 59_900, currency: 'RUB' },
        };
        return current;
      }
      current = options.cancel?.() ?? {
        ...current,
        auto_renew: false,
        can_enable_autorenew: true,
        renewal_terms: {
          amount: 59_900,
          period_days: 30,
          next_charge_at: UNTIL,
          document_id: DOC_ID,
          revocation_id: null,
        },
        next_charge_at: null,
        next_charge_amount: null,
      };
      return current;
    }
    throw new Error(`нет ответа для ${path}`);
  };
  return { handler, posts };
}

const pane = (app: Awaited<ReturnType<typeof renderApp>>) => app.pane('profile');
const card = (app: Awaited<ReturnType<typeof renderApp>>) =>
  pane(app)?.querySelector<HTMLElement>('section') ?? null;
/** Неразрывные пробелы («29 дней», «499 ₽» не переносятся) — обычными, для сравнения. */
const plain = (text: string | null | undefined) => (text ?? '').replaceAll('\u00a0', ' ');
/** Строки карточки: «подпись — значение». */
const rows = (app: Awaited<ReturnType<typeof renderApp>>) =>
  [...(card(app)?.querySelectorAll('dl > div') ?? [])].map((row) =>
    plain(`${row.querySelector('dt')?.textContent} — ${row.querySelector('dd')?.textContent}`),
  );
/** Кнопку можно нажать: пока статус грузится, «Отменить подписку» недоступна. */
const enabled = async (name: string) =>
  vi.waitFor(() => {
    const element = button(name) as HTMLButtonElement | null;
    if (element === null || element.disabled) throw new Error(`«${name}» недоступна`);
    return element;
  });
const button = (name: string) =>
  [...(document.querySelectorAll('button') ?? [])].find(
    (element) => element.textContent?.trim() === name,
  ) ?? null;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const renewButton = () =>
  [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (element) => element.textContent?.trim() === T.enable,
  );

describe('форматы', () => {
  it('дата — «26 октября 2026» по Москве, без «г.»; дни — по правилам числа', () => {
    expect(formatDate(UNTIL)).toBe('26 октября 2026');
    // 23:30 UTC 31 октября — уже 1 ноября по Москве.
    expect(formatDate('2026-10-31T23:30:00.000Z')).toBe('1 ноября 2026');
    expect([0, 1, 2, 5, 11, 21, 22, 29].map((days) => plain(formatDays(days)))).toEqual([
      '0 дней',
      '1 день',
      '2 дня',
      '5 дней',
      '11 дней',
      '21 день',
      '22 дня',
      '29 дней',
    ]);
  });
});

describe('состояния (§8.1)', () => {
  it('оплачено, автопродление включено [9305]', async () => {
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: billingApi(status()).handler,
    });
    await vi.waitFor(() => expect(card(app)?.textContent).toContain(T.chips.paid));
    expect(card(app)?.textContent).toContain('Подписка Корзина');
    expect(plain(card(app)?.textContent)).toContain('499 ₽/мес');
    expect(rows(app)).toEqual([
      'Доступ активен до — 26 октября 2026',
      'Осталось — 29 дней',
      'Автопродление — Включено',
      'Следующее списание — 26 октября 2026, 499 ₽',
    ]);
    expect(button(T.cancel)).not.toBeNull();
    expect(pane(app)?.textContent).toContain(T.note);
  });

  it('нет доступа [9327]: заголовок-состояние, абзац, плашка и кнопка оплаты', async () => {
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'inactive' }),
      api: billingApi(
        status({
          status: 'inactive',
          access_until: null,
          days_left: 0,
          auto_renew: false,
          next_charge_at: null,
          next_charge_amount: null,
          provider: null,
          card: null,
        }),
      ).handler,
    });
    await vi.waitFor(() => expect(card(app)?.textContent).toContain(T.chips.inactive));
    expect(card(app)?.querySelector('h2')?.textContent).toBe(T.noAccess.title);
    expect(card(app)?.textContent).toContain(T.noAccess.description);
    expect(rows(app)).toEqual([
      'Оплаченный период до — Нет активного периода',
      'Автопродление — Выключено',
      'Следующее списание — Не запланировано',
    ]);
    expect(card(app)?.textContent).toContain(T.plaque);
    expect(button(T.cancel)).toBeNull();
  });

  it('бесплатный месяц: чип, тариф, без строки списания, плашка', async () => {
    const app = await renderApp('/profile/settings', {
      boot: boot(),
      api: billingApi(
        status({
          status: 'trial',
          days_left: 30,
          auto_renew: false,
          next_charge_at: null,
          next_charge_amount: null,
          provider: null,
          card: null,
        }),
      ).handler,
    });
    await vi.waitFor(() => expect(card(app)?.textContent).toContain(T.chips.trial));
    expect(rows(app)).toEqual([
      'Доступ активен до — 26 октября 2026',
      'Осталось — 30 дней',
      'Автопродление — Выключено',
    ]);
    expect(card(app)?.textContent).toContain(T.plaque);
  });

  it('после отмены автопродления [9444]: «Доступ активен» на месте цены, плашка до даты; `past_due` — свой чип и кнопка', async () => {
    const off = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: billingApi(status({ auto_renew: false, next_charge_at: null, next_charge_amount: null }))
        .handler,
    });
    await vi.waitFor(() => expect(rows(off)).toHaveLength(4));
    expect(card(off)?.textContent).toContain(T.chips.paid);
    expect(card(off)?.textContent).toContain(T.active);
    expect(plain(card(off)?.textContent)).not.toContain('499 ₽');
    expect(rows(off)).toEqual([
      'Доступ активен до — 26 октября 2026',
      'Осталось — 29 дней',
      'Автопродление — Выключено',
      'Следующее списание — Не запланировано',
    ]);
    expect(card(off)?.textContent).toContain(
      'Доступ сохранится до 26 октября 2026. Новых списаний не будет.',
    );
    expect(button(T.cancel)).toBeNull();
    unmountAll();

    const pastDue = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: billingApi(status({ status: 'past_due', next_charge_at: '2026-10-27T09:00:00.000Z' }))
        .handler,
    });
    await vi.waitFor(() => expect(card(pastDue)?.textContent).toContain(T.chips.pastDue));
    expect(rows(pastDue).at(-1)).toBe('Следующее списание — 27 октября 2026, 499 ₽');
    expect(button(T.cancel)).not.toBeNull();
  });

  it('подписка звёздами — цена и списание в ⭐', async () => {
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: billingApi(
        status({
          provider: 'stars',
          next_charge_amount: { amount: 299, currency: 'XTR' },
          card: null,
        }),
      ).handler,
    });
    await vi.waitFor(() => expect(plain(card(app)?.textContent)).toContain('299 ⭐/мес'));
    expect(rows(app).at(-1)).toBe('Следующее списание — 26 октября 2026, 299 ⭐');
  });

  it('статус не загрузился — текст вместо карточки', async () => {
    const app = await renderApp('/profile/settings', {
      boot: boot(),
      api: () => {
        throw new ApiError(503, undefined, 'недоступен');
      },
    });
    await vi.waitFor(() => expect(pane(app)?.querySelector('[role="status"], p')).not.toBeNull());
    await vi.waitFor(() => expect(card(app)).toBeNull());
    expect(pane(app)?.textContent).not.toContain(T.note);
  });
});

describe('«Отменить подписку» (376-ФЗ; шторки 9441, 9443)', () => {
  it('«Уверены, что хотите уйти?»: «ОСТАВИТЬ ДОСТУП» — без запроса; «Всё равно отменить» — отказ и итог «Автопродление отключено»', async () => {
    const api = billingApi(status());
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: api.handler,
    });
    const historyLength = app.router.history.length;

    await app.click(await enabled(T.cancel));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'cancel' });
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(T.confirm.title));
    expect(dialog()?.textContent).toContain(T.confirm.description);
    await app.click(button(T.confirm.keep));
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
    expect(api.posts).toEqual([]);

    await app.click(await enabled(T.cancel));
    await act(async () => (await enabled(T.confirm.confirm)).click());
    await vi.waitFor(() => expect(api.posts).toEqual([{ enabled: false }]));
    // Итог — поверх экрана в новом состоянии [9443, 9444].
    await vi.waitFor(() =>
      expect(app.router.state.location.search).toMatchObject({ sheet: 'cancelled' }),
    );
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(T.done.title));
    expect(dialog()?.textContent).toContain(
      'Доступ к Корзине сохранится до 26 октября 2026. Новых списаний не будет.',
    );
    await vi.waitFor(() => expect(rows(app)[2]).toBe('Автопродление — Выключено'));
    expect(card(app)?.textContent).toContain(T.active);
    expect(button(T.cancel)).toBeNull();

    await app.click(await enabled(T.done.ok));
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
    // Шторки открывались и закрывались заменой записи — история та же.
    expect(app.router.history.length).toBe(historyLength);
  });

  it('`?sheet=cancelled` по ссылке при включённом автопродлении — итога нет', async () => {
    const app = await renderApp('/profile/settings?sheet=cancelled', {
      boot: boot({ access: 'paid' }),
      api: billingApi(status()).handler,
    });
    await vi.waitFor(() => expect(rows(app)).toHaveLength(4));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(dialog()).toBeNull();
  });

  it('отказ не прошёл — шторка закрыта, сообщение; автопродление по-прежнему включено', async () => {
    const api = billingApi(status(), {
      cancel: () => {
        throw new ApiError(500, 'internal', 'сбой');
      },
    });
    const app = await renderApp('/profile/settings?sheet=cancel', {
      boot: boot({ access: 'paid' }),
      api: api.handler,
    });
    await vi.waitFor(() => expect(rows(app)).toHaveLength(4));
    await act(async () => (await enabled(T.confirm.confirm)).click());
    await vi.waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(T.cancelFailed),
    );
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
    expect(rows(app)[2]).toBe('Автопродление — Включено');
  });
});

const renewalTerms = {
  amount: 59_900,
  period_days: 30,
  next_charge_at: UNTIL,
  document_id: DOC_ID,
  revocation_id: null,
};
const renewable = () =>
  status({
    auto_renew: false,
    next_charge_at: null,
    next_charge_amount: null,
    can_enable_autorenew: true,
    renewal_terms: renewalTerms,
  });

describe('включение автопродления', () => {
  it('сумма подписки, новое непредзаполненное согласие, без изменения оплаченного периода; можно отключить снова', async () => {
    const api = billingApi(renewable());
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: api.handler,
    });
    await app.click(await enabled(T.enable));
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(T.renew.title));
    expect(plain(dialog()?.textContent)).toContain('599 ₽ каждые 30 дней');
    expect(dialog()?.textContent).toContain('Сейчас оплата не требуется');
    expect(dialog()?.querySelector('a')?.getAttribute('href')).toMatch(/\/offer#autopay$/);
    let checkbox = dialog()?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.checked).toBe(false);
    expect(renewButton()?.disabled).toBe(true);
    expect(api.posts).toEqual([]);
    await app.click(checkbox ?? null);
    await app.click(await enabled(T.renew.keep));
    await vi.waitFor(() => expect(app.router.state.location.searchStr).toBe(''));
    expect(api.posts).toEqual([]);
    // Повторное открытие не наследует уже поставленную галочку.
    await app.click(await enabled(T.enable));
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(AUTORENEW_CONSENT_TEXT));
    checkbox = dialog()?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.checked).toBe(false);
    await app.click(checkbox ?? null);
    await app.click(renewButton() ?? null);
    await vi.waitFor(() =>
      expect(api.posts).toEqual([
        {
          enabled: true,
          subscription_id: SUB_ID,
          accept_autopay: true,
          expected_terms: renewalTerms,
        },
      ]),
    );
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(T.renew.done));
    expect(rows(app)[0]).toBe('Доступ активен до — 26 октября 2026');
    expect(rows(app)[2]).toBe('Автопродление — Включено');
    expect(rows(app)[3]).toBe('Следующее списание — 26 октября 2026, 599 ₽');
    await app.click(await enabled(T.done.ok));
    await app.click(await enabled(T.cancel));
    await app.click(await enabled(T.confirm.confirm));
    await vi.waitFor(() => expect(api.posts.at(-1)).toEqual({ enabled: false }));
    await vi.waitFor(() => expect(rows(app)[2]).toBe('Автопродление — Выключено'));
    expect(rows(app)[0]).toBe('Доступ активен до — 26 октября 2026');
  });

  it('фоновое обновление не меняет подтверждаемые сумму и редакцию', async () => {
    const api = billingApi(renewable());
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: api.handler,
    });
    await app.click(await enabled(T.enable));
    await vi.waitFor(() => expect(dialog()?.querySelector('input')).not.toBeNull());
    await app.click(dialog()?.querySelector('input') ?? null);
    await act(async () => {
      app.queryClient.setQueryData(billingQueryKey, {
        ...renewable(),
        renewal_terms: { ...renewalTerms, amount: 79_900 },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(plain(dialog()?.textContent)).toContain('599 ₽ каждые 30 дней');
    expect(plain(dialog()?.textContent)).not.toContain('799 ₽');
    await app.click(renewButton() ?? null);
    await vi.waitFor(() =>
      expect(api.posts).toEqual([
        {
          enabled: true,
          subscription_id: SUB_ID,
          accept_autopay: true,
          expected_terms: renewalTerms,
        },
      ]),
    );
  });

  it('ошибка включения — статус не меняется, показано сообщение; нет кнопки включения для неподходящей карты', async () => {
    const api = billingApi(renewable(), {
      enable: () => {
        throw new ApiError(409, 'conflict', 'Изменились условия');
      },
    });
    const app = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: api.handler,
    });
    await app.click(await enabled(T.enable));
    await vi.waitFor(() => expect(dialog()?.querySelector('input')).not.toBeNull());
    await app.click(dialog()?.querySelector('input') ?? null);
    await app.click(renewButton() ?? null);
    await vi.waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(T.enableFailed),
    );
    expect(rows(app)[2]).toBe('Автопродление — Выключено');
    unmountAll();
    const fallback = await renderApp('/profile/settings', {
      boot: boot({ access: 'paid' }),
      api: billingApi(status({ auto_renew: false, next_charge_at: null })).handler,
    });
    await vi.waitFor(() => expect(rows(fallback)).toHaveLength(4));
    expect(button(T.enable)).toBeNull();
    expect(button(T.subscribe)).not.toBeNull();
  });
});
