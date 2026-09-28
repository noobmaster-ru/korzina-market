import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { STATE_TEXTS, SUPPLIERS_TEXTS } from '../src/texts.ts';
import { boot, supplier, uuid, WOMEN } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Поставщики (этап 3.5, PLAN §2.2) [9314, 9316], фильтр по категориям [9315], paywall
// (решение 5, §6.2: список только с доступом).

afterEach(unmountAll);

// Список виртуализирован (suppliers/virtual-rows.tsx): строки считаются от высоты скролл-контейнера
// (`offsetHeight`), а в happy-dom раскладки нет — у всех элементов размер 0, и в список не попала
// бы ни одна строка. Контейнеру таба (корень TabScreen) даём размер кадра 390×719; строки остаются
// нулевой высоты — все помещаются в «экран». Саму виртуализацию проверяет E2E в браузере
// (e2e/suppliers.spec.ts).
// Шпионы — перед каждым тестом: конфиг снимает их сам (`restoreMocks`).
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

const NEW_YEAR = uuid(103);
const ISMAT = supplier(1, 'К Б 2А-34 Женская одежда ISMAT', {
  description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
});
const VIBESHOP = supplier(2, 'VIBESHOP', { avatar: null });
const ALL = [ISMAT, VIBESHOP];

/** Ответ списка по фильтру: «Женщинам» — только ISMAT, «Новый Год» — никого. */
function suppliersApi(path: string, options: RequestOptions) {
  const url = new URL(path, 'https://app.test');
  if (url.pathname === '/api/v1/suppliers') {
    const categories = url.searchParams.get('categories');
    if (categories === null) return { items: ALL, next_cursor: null };
    const ids = categories.split(',');
    return { items: ids.includes(WOMEN) ? [ISMAT] : [], next_cursor: null };
  }
  if (url.pathname.startsWith('/api/v1/favorites/suppliers/')) {
    return { products: 0, suppliers: options.method === 'PUT' ? 1 : 0, total: 1 };
  }
  throw new ApiError(404, 'not_found', `нет ${path}`);
}

type App = Awaited<ReturnType<typeof renderApp>>;

const button = (root: ParentNode | null | undefined, name: string) =>
  [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (element) =>
      element.getAttribute('aria-label') === name || element.textContent?.trim() === name,
  ) ?? null;

/** Строка списка — кнопка с аватаром и именем (в ней и описание). */
const rowButton = (app: App, name: string) =>
  [...(app.pane('catalog')?.querySelectorAll<HTMLButtonElement>('li button') ?? [])].find(
    (element) => element.textContent?.startsWith(name),
  ) ?? null;

const listRequests = (app: App) =>
  app.requests
    .map(({ path }) => new URL(path, 'https://app.test'))
    .filter((url) => url.pathname === '/api/v1/suppliers')
    .map((url) => url.searchParams.get('categories'));

const dialog = () => document.querySelector('[role="dialog"]');

/** Кнопка шторки по тексту: «Сбросить», «Применить». */
const chipButton = (name: string) => button(dialog(), name);

/** Закрыть шторку, как пользователь: Escape (свайп и тап по подложке — тот же onOpenChange). */
async function closeSheet(app: App) {
  await act(async () => {
    dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await vi.waitFor(() => expect(app.router.state.location.search).not.toHaveProperty('sheet'));
}

describe('поставщики [9314]', () => {
  it('шапка, карточка «Все категории» и список: имя, описание, сердце', async () => {
    const app = await renderApp('/catalog/suppliers', { boot: boot(), api: suppliersApi });
    const pane = () => app.pane('catalog');
    await vi.waitFor(() => expect(pane()?.textContent).toContain(ISMAT.name));
    expect(pane()?.querySelector('h1')?.textContent).toBe(SUPPLIERS_TEXTS.title);
    expect(pane()?.textContent).toContain(SUPPLIERS_TEXTS.filter.all);
    expect(pane()?.textContent).toContain(SUPPLIERS_TEXTS.filter.allSubtitle);
    expect(pane()?.textContent).toContain(ISMAT.description);
    expect(pane()?.textContent).toContain(VIBESHOP.name);
    // Аватар — <picture> AVIF → WebP (§5.3), у поставщика без аватара — плейсхолдер.
    expect(pane()?.querySelector('li picture source')?.getAttribute('type')).toBe('image/avif');
    expect(pane()?.querySelectorAll('[data-state="placeholder"]')).toHaveLength(1);
    expect(listRequests(app)).toEqual([null]);
  });

  it('строка открывает страницу поставщика в стеке таба', async () => {
    const app = await renderApp('/catalog/suppliers', { boot: boot(), api: suppliersApi });
    await vi.waitFor(() => expect(rowButton(app, ISMAT.name)).not.toBeNull());
    await app.click(rowButton(app, ISMAT.name));
    expect(app.router.state.location.pathname).toBe(`/catalog/s/${ISMAT.id}`);
  });

  it('сердце — поставщик в избранное (PUT), бейдж нав-бара +1', async () => {
    const app = await renderApp('/catalog/suppliers', { boot: boot(), api: suppliersApi });
    const heart = () =>
      app
        .pane('catalog')
        ?.querySelector<HTMLButtonElement>(
          `li button[aria-label="${SUPPLIERS_TEXTS.favoriteLabel}"]`,
        ) ?? null;
    await vi.waitFor(() => expect(heart()).not.toBeNull());
    await app.click(heart());
    await vi.waitFor(() => expect(heart()?.getAttribute('aria-pressed')).toBe('true'));
    expect(app.navButton('favorites').textContent).toContain('1');
    await vi.waitFor(() =>
      expect(app.requests).toContainEqual({
        path: `/api/v1/favorites/suppliers/${ISMAT.id}`,
        method: 'PUT',
      }),
    );
  });

  it('402 на избранное (доступ кончился) — сердце откатывается, шторка оплаты', async () => {
    const app = await renderApp('/catalog/suppliers', {
      boot: boot(),
      api: (path, options) => {
        if (path.startsWith('/api/v1/favorites/suppliers/')) {
          throw new ApiError(402, 'payment_required', 'нет доступа');
        }
        return suppliersApi(path, options);
      },
    });
    const heart = () =>
      app
        .pane('catalog')
        ?.querySelector<HTMLButtonElement>(
          `li button[aria-label="${SUPPLIERS_TEXTS.favoriteLabel}"]`,
        ) ?? null;
    await vi.waitFor(() => expect(heart()).not.toBeNull());
    await app.click(heart());
    await vi.waitFor(() =>
      expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' }),
    );
    await vi.waitFor(() => expect(heart()?.getAttribute('aria-pressed')).toBe('false'));
    expect(app.navButton('favorites').textContent).not.toContain('1');
  });
});

describe('фильтр по категориям [9315]', () => {
  it('«Фильтры» — шторка ?sheet=filter; чипы — черновик, список фильтрует «Применить»', async () => {
    const app = await renderApp('/catalog/suppliers', { boot: boot(), api: suppliersApi });
    await vi.waitFor(() => expect(button(app.pane('catalog'), 'Фильтры')).not.toBeNull());
    await app.click(button(app.pane('catalog'), SUPPLIERS_TEXTS.filter.button));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'filter' });
    // Чипы — корни дерева bootstrap в порядке каталога [9315].
    await vi.waitFor(() => expect(button(dialog(), 'Женщинам')).not.toBeNull());
    expect(dialog()?.textContent).toContain(SUPPLIERS_TEXTS.sheet.subtitle);
    const chips = [...(dialog()?.querySelectorAll('li button') ?? [])].map((b) => b.textContent);
    expect(chips).toEqual(['Женщинам', 'Новый Год']);
    expect(chipButton(SUPPLIERS_TEXTS.sheet.reset)?.disabled).toBe(true);

    // Чип меняет только выбор в шторке: адрес и список прежние.
    await app.click(button(dialog(), 'Женщинам'));
    expect(button(dialog(), 'Женщинам')?.getAttribute('aria-pressed')).toBe('true');
    expect(app.router.state.location.search).not.toHaveProperty('categories');
    expect(listRequests(app)).toEqual([null]);

    // «Применить» — фильтр в адрес и в запрос, шторка закрыта.
    await app.click(chipButton(SUPPLIERS_TEXTS.sheet.apply));
    expect(app.router.state.location.search).toMatchObject({ categories: WOMEN });
    expect(app.router.state.location.search).not.toHaveProperty('sheet');
    await vi.waitFor(() => expect(listRequests(app)).toEqual([null, WOMEN]));
    // Выбранный фильтр — наши тексты карточки [ждём скрин].
    const card = app.pane('catalog')?.querySelector('section');
    expect(card?.querySelector('h2')?.textContent).toBe('Женщинам');
    expect(card?.textContent).toContain(SUPPLIERS_TEXTS.filter.selectedSubtitle);
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).not.toContain(VIBESHOP.name));

    // Снова «Фильтры»: в шторке применённый выбор; второй чип — логика ИЛИ, порядок каталога.
    await app.click(button(app.pane('catalog'), SUPPLIERS_TEXTS.filter.button));
    await vi.waitFor(() =>
      expect(button(dialog(), 'Женщинам')?.getAttribute('aria-pressed')).toBe('true'),
    );
    await app.click(button(dialog(), 'Новый Год'));
    await app.click(chipButton(SUPPLIERS_TEXTS.sheet.apply));
    expect(app.router.state.location.search).toMatchObject({
      categories: `${WOMEN},${NEW_YEAR}`,
    });
    expect(card?.querySelector('h2')?.textContent).toBe('Женщинам, Новый Год');

    // «Сбросить» снимает выбор в шторке; применить пустой — снова все поставщики.
    await app.click(button(app.pane('catalog'), SUPPLIERS_TEXTS.filter.button));
    await vi.waitFor(() => expect(chipButton(SUPPLIERS_TEXTS.sheet.reset)?.disabled).toBe(false));
    await app.click(chipButton(SUPPLIERS_TEXTS.sheet.reset));
    expect(button(dialog(), 'Женщинам')?.getAttribute('aria-pressed')).toBe('false');
    expect(chipButton(SUPPLIERS_TEXTS.sheet.reset)?.disabled).toBe(true);
    expect(app.router.state.location.search).toMatchObject({ categories: `${WOMEN},${NEW_YEAR}` });
    await app.click(chipButton(SUPPLIERS_TEXTS.sheet.apply));
    expect(app.router.state.location.search).not.toHaveProperty('categories');
    expect(card?.querySelector('h2')?.textContent).toBe(SUPPLIERS_TEXTS.filter.all);
  });

  it('закрыли шторку, не нажав «Применить», — напоминание; его «Применить» применяет выбор', async () => {
    const app = await renderApp('/catalog/suppliers?sheet=filter', {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(button(dialog(), 'Женщинам')).not.toBeNull());
    await app.click(button(dialog(), 'Женщинам'));
    await closeSheet(app);
    expect(app.router.state.location.search).not.toHaveProperty('categories');
    const status = () => document.body.querySelector('[role="status"]');
    await vi.waitFor(() =>
      expect(status()?.textContent).toContain(SUPPLIERS_TEXTS.filterReminder.text),
    );

    await app.click(button(status(), SUPPLIERS_TEXTS.filterReminder.action));
    expect(app.router.state.location.search).toMatchObject({ categories: WOMEN });
    expect(status()).toBeNull();
    await vi.waitFor(() => expect(listRequests(app)).toEqual([null, WOMEN]));
  });

  it('напоминание: снова «Фильтры» — черновик на месте; закрыли без изменений — напоминания нет', async () => {
    const app = await renderApp('/catalog/suppliers?sheet=filter', {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(button(dialog(), 'Новый Год')).not.toBeNull());
    await app.click(button(dialog(), 'Новый Год'));
    await closeSheet(app);
    const status = () => document.body.querySelector('[role="status"]');
    await vi.waitFor(() => expect(status()).not.toBeNull());

    await app.click(button(app.pane('catalog'), SUPPLIERS_TEXTS.filter.button));
    expect(status()).toBeNull();
    await vi.waitFor(() =>
      expect(button(dialog(), 'Новый Год')?.getAttribute('aria-pressed')).toBe('true'),
    );
    // Вернули как было — закрыть можно без напоминания.
    await app.click(button(dialog(), 'Новый Год'));
    await closeSheet(app);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(status()).toBeNull();
  });

  it('фильтр из ссылки: действующие корневые категории применяются, лишние id — нет', async () => {
    const app = await renderApp(`/catalog/suppliers?categories=${uuid(999)},${WOMEN},${WOMEN}`, {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(ISMAT.name));
    expect(listRequests(app)).toEqual([WOMEN]);
    expect(app.pane('catalog')?.querySelector('h2')?.textContent).toBe('Женщинам');
  });

  it('в выбранных категориях никого — заглушка вместо списка', async () => {
    const app = await renderApp(`/catalog/suppliers?categories=${NEW_YEAR}`, {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.suppliersFilterEmpty));
    expect(app.pane('catalog')?.querySelector('ul')).toBeNull();
  });
});

describe('поставщики: состояния и доступ', () => {
  it('поставщиков нет — заглушка', async () => {
    const app = await renderApp('/catalog/suppliers', {
      boot: boot(),
      api: () => ({ items: [], next_cursor: null }),
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.suppliersEmpty));
  });

  it('сбой загрузки — текст ошибки', async () => {
    const app = await renderApp('/catalog/suppliers', {
      boot: boot(),
      api: () => {
        throw new Error('network');
      },
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.loadError));
  });

  it('без доступа — карточка подписки вместо фильтра и списка, запроса нет; кнопка — оплата', async () => {
    const app = await renderApp('/catalog/suppliers', {
      boot: boot({ access: 'inactive' }),
      api: suppliersApi,
    });
    const pane = () => app.pane('catalog');
    await vi.waitFor(() => expect(pane()?.textContent).toContain(SUPPLIERS_TEXTS.locked.title));
    expect(pane()?.textContent).toContain(SUPPLIERS_TEXTS.locked.text);
    expect(button(pane(), SUPPLIERS_TEXTS.filter.button)).toBeNull();
    expect(pane()?.querySelector('ul')).toBeNull();
    expect(listRequests(app)).toEqual([]);
    expect(app.router.state.location.search).not.toHaveProperty('sheet');

    await app.click(button(pane(), SUPPLIERS_TEXTS.locked.action));
    expect(app.router.state.location.pathname).toBe('/catalog/suppliers');
    expect(app.router.state.location.search).toMatchObject({ sheet: 'payment' });
  });

  it('402 (доступ кончился после старта) — та же карточка подписки', async () => {
    const app = await renderApp('/catalog/suppliers', {
      boot: boot(),
      api: () => {
        throw new ApiError(402, 'payment_required', 'нет доступа');
      },
    });
    await vi.waitFor(() =>
      expect(app.pane('catalog')?.textContent).toContain(SUPPLIERS_TEXTS.locked.title),
    );
    expect(listRequests(app)).toEqual([null]);
    expect(app.router.state.location.search).not.toHaveProperty('sheet');
  });

  it('плитка «Поставщики» без доступа — экран поставщиков с карточкой подписки', async () => {
    const app = await renderApp('/catalog', {
      boot: boot({ access: 'inactive' }),
      api: suppliersApi,
    });
    const tile = () =>
      [...(app.pane('catalog')?.querySelectorAll('button') ?? [])].find(
        (element) => element.textContent === 'Поставщики',
      ) ?? null;
    await vi.waitFor(() => expect(tile()).not.toBeNull());
    await app.click(tile());
    expect(app.router.state.location.pathname).toBe('/catalog/suppliers');
    await vi.waitFor(() =>
      expect(app.pane('catalog')?.textContent).toContain(SUPPLIERS_TEXTS.locked.title),
    );
    expect(listRequests(app)).toEqual([]);
  });
});
