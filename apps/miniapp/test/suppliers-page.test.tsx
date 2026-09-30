import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { STATE_TEXTS, SUPPLIERS_TEXTS } from '../src/texts.ts';
import { boot, supplier, uuid, WOMEN } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Поставщики (этап 3.5, PLAN §2.2) [9314, 9316], фильтр по категориям [9315; с выбором — 9445,
// 9446], paywall (решение 5, §6.2: список только с доступом).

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

/** Карточка фильтра над списком [9314, 9446]. */
const filterCard = (app: App) => app.pane('catalog')?.querySelector('section') ?? null;

/** Чипы карточки с выбором [9446]: выбранные категории и последним — «Сбросить». */
const cardChips = (app: App) =>
  [...(filterCard(app)?.querySelectorAll('ul li') ?? [])].map((li) => li.textContent);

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

describe('фильтр по категориям [9315, 9445, 9446]', () => {
  it('«Фильтры» — шторка ?sheet=filter; чип сразу фильтрует список, шторка остаётся открытой', async () => {
    const app = await renderApp('/catalog/suppliers', { boot: boot(), api: suppliersApi });
    await vi.waitFor(() => expect(button(app.pane('catalog'), 'Фильтры')).not.toBeNull());
    await app.click(button(app.pane('catalog'), SUPPLIERS_TEXTS.filter.button));
    expect(app.router.state.location.search).toMatchObject({ sheet: 'filter' });
    // Чипы — корни дерева bootstrap в порядке каталога [9315]; без выбора «Сбросить» нет.
    await vi.waitFor(() => expect(button(dialog(), 'Женщинам')).not.toBeNull());
    expect(dialog()?.textContent).toContain(SUPPLIERS_TEXTS.sheet.subtitle);
    const chips = [...(dialog()?.querySelectorAll('li button') ?? [])].map((b) => b.textContent);
    expect(chips).toEqual(['Женщинам', 'Новый Год']);
    expect(button(dialog(), SUPPLIERS_TEXTS.reset)).toBeNull();

    // Чип — фильтр сразу в адрес и в запрос (решение заказчика 30.09.2026), шторка открыта.
    await app.click(button(dialog(), 'Женщинам'));
    expect(button(dialog(), 'Женщинам')?.getAttribute('aria-pressed')).toBe('true');
    expect(app.router.state.location.search).toMatchObject({ categories: WOMEN, sheet: 'filter' });
    await vi.waitFor(() => expect(listRequests(app)).toEqual([null, WOMEN]));
    // Шторка [9445]: «1 выбрано» и «Сбросить» в шапке; карточка под ней [9446] — уже с выбором.
    expect(dialog()?.textContent).toContain(SUPPLIERS_TEXTS.filter.selected(1));
    expect(button(dialog(), SUPPLIERS_TEXTS.reset)).not.toBeNull();
    expect(filterCard(app)?.querySelector('h2')?.textContent).toBe('1 выбрано');
    expect(filterCard(app)?.textContent).toContain(SUPPLIERS_TEXTS.filter.selectedSubtitle);
    expect(cardChips(app)).toEqual(['Женщинам', SUPPLIERS_TEXTS.reset]);
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).not.toContain(VIBESHOP.name));

    // Второй чип — логика ИЛИ, порядок каталога.
    await app.click(button(dialog(), 'Новый Год'));
    expect(app.router.state.location.search).toMatchObject({
      categories: `${WOMEN},${NEW_YEAR}`,
      sheet: 'filter',
    });
    expect(filterCard(app)?.querySelector('h2')?.textContent).toBe('2 выбрано');
    expect(cardChips(app)).toEqual(['Женщинам', 'Новый Год', SUPPLIERS_TEXTS.reset]);

    // «Сбросить» в шапке — весь выбор снят, шторка открыта, снова все поставщики.
    await app.click(button(dialog(), SUPPLIERS_TEXTS.reset));
    expect(app.router.state.location.search).not.toHaveProperty('categories');
    expect(app.router.state.location.search).toMatchObject({ sheet: 'filter' });
    expect(button(dialog(), 'Женщинам')?.getAttribute('aria-pressed')).toBe('false');
    expect(button(dialog(), SUPPLIERS_TEXTS.reset)).toBeNull();
    expect(dialog()?.textContent).toContain(SUPPLIERS_TEXTS.sheet.subtitle);
    expect(filterCard(app)?.querySelector('h2')?.textContent).toBe(SUPPLIERS_TEXTS.filter.all);
    expect(cardChips(app)).toEqual([]);
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(VIBESHOP.name));
  });

  it('закрыть шторку — выбор остаётся, напоминания нет', async () => {
    const app = await renderApp('/catalog/suppliers?sheet=filter', {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(button(dialog(), 'Женщинам')).not.toBeNull());
    await app.click(button(dialog(), 'Женщинам'));
    await closeSheet(app);
    expect(app.router.state.location.search).toMatchObject({ categories: WOMEN });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.body.querySelector('[role="status"]')).toBeNull();
    expect(cardChips(app)).toEqual(['Женщинам', SUPPLIERS_TEXTS.reset]);
  });

  it('«Сбросить» в карточке [9446] снимает фильтр', async () => {
    const app = await renderApp(`/catalog/suppliers?categories=${WOMEN},${NEW_YEAR}`, {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() =>
      expect(cardChips(app)).toEqual(['Женщинам', 'Новый Год', SUPPLIERS_TEXTS.reset]),
    );
    await app.click(button(filterCard(app), SUPPLIERS_TEXTS.reset));
    expect(app.router.state.location.search).not.toHaveProperty('categories');
    await vi.waitFor(() => expect(listRequests(app)).toEqual([`${WOMEN},${NEW_YEAR}`, null]));
    expect(filterCard(app)?.querySelector('h2')?.textContent).toBe(SUPPLIERS_TEXTS.filter.all);
  });

  it('фильтр из ссылки: действующие корневые категории применяются, лишние id — нет', async () => {
    const app = await renderApp(`/catalog/suppliers?categories=${uuid(999)},${WOMEN},${WOMEN}`, {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(ISMAT.name));
    expect(listRequests(app)).toEqual([WOMEN]);
    expect(filterCard(app)?.querySelector('h2')?.textContent).toBe('1 выбрано');
    expect(cardChips(app)).toEqual(['Женщинам', SUPPLIERS_TEXTS.reset]);
  });

  it('в выбранных категориях никого — заглушка вместо списка', async () => {
    const app = await renderApp(`/catalog/suppliers?categories=${NEW_YEAR}`, {
      boot: boot(),
      api: suppliersApi,
    });
    await vi.waitFor(() => expect(app.text()).toContain(STATE_TEXTS.suppliersFilterEmpty));
    // Списка нет — есть только чипы карточки фильтра.
    const lists = [...(app.pane('catalog')?.querySelectorAll('ul') ?? [])];
    expect(lists.filter((list) => !filterCard(app)?.contains(list))).toEqual([]);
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
