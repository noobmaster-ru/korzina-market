import type { FaqResponse } from '@tema/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client.ts';
import { FAQ_TEXTS, PROFILE_TEXTS, STATE_TEXTS } from '../src/texts.ts';
import { boot, uuid } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// FAQ приложения (этап 3.7, PLAN §2.2) [9306–9313]: вопросы и ответы с сервера, несколько
// раскрытых пунктов, «назад» — в «Профиль».

afterEach(unmountAll);

const FAQ: FaqResponse = {
  items: [
    {
      id: uuid(801),
      question: 'Как оформить заказ?',
      answer_blocks: [
        { type: 'paragraph', text: '{BRAND} — это каталог поставщиков, а не интернет-магазин.' },
        { type: 'bullets', items: ['Откройте пост поставщика.', 'Перейдите по ссылке в посте.'] },
        { type: 'paragraph', text: 'Все заказы оформляются напрямую у поставщиков.' },
      ],
    },
    {
      id: uuid(802),
      question: 'Почему доставка платная?',
      answer_blocks: [{ type: 'paragraph', text: 'Мы не занимаемся доставкой товаров.' }],
    },
  ],
};

type App = Awaited<ReturnType<typeof renderApp>>;

const pane = (app: App) => app.pane('profile');

const trigger = (app: App, question: string) =>
  [...(pane(app)?.querySelectorAll<HTMLButtonElement>('button[aria-expanded]') ?? [])].find(
    (element) => element.textContent === question,
  ) ?? null;

describe('FAQ [9306]', () => {
  it('шапка и подзаголовок; вопросы с сервера, все закрыты; ответ — абзацы и списки', async () => {
    const app = await renderApp('/profile/faq', { boot: boot(), api: () => FAQ });
    await vi.waitFor(() => expect(trigger(app, 'Как оформить заказ?')).not.toBeNull());
    expect(pane(app)?.querySelector('h1')?.textContent).toBe(FAQ_TEXTS.title);
    expect(pane(app)?.textContent).toContain(FAQ_TEXTS.subtitle);
    expect(app.requests).toEqual([{ path: '/api/v1/faq', method: 'GET' }]);

    // При открытии все закрыты (решение заказчика, §19 п. 49).
    expect(trigger(app, 'Как оформить заказ?')?.getAttribute('aria-expanded')).toBe('false');
    expect(trigger(app, 'Почему доставка платная?')?.getAttribute('aria-expanded')).toBe('false');
    await app.click(trigger(app, 'Как оформить заказ?'));
    expect(trigger(app, 'Как оформить заказ?')?.getAttribute('aria-expanded')).toBe('true');
    const panel = pane(app)?.querySelector('[role="region"]');
    expect([...(panel?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      '{BRAND} — это каталог поставщиков, а не интернет-магазин.',
      'Все заказы оформляются напрямую у поставщиков.',
    ]);
    expect(panel?.querySelectorAll('ul li')).toHaveLength(2);

    // Раскрыть можно несколько пунктов сразу [9307].
    await app.click(trigger(app, 'Почему доставка платная?'));
    expect(trigger(app, 'Как оформить заказ?')?.getAttribute('aria-expanded')).toBe('true');
    expect(trigger(app, 'Почему доставка платная?')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('из «Профиля» и «назад» — обратно в «Профиль»', async () => {
    const app = await renderApp('/profile', { boot: boot(), api: () => FAQ });
    const faqRow = () =>
      [...(pane(app)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((element) =>
        element.textContent?.startsWith(PROFILE_TEXTS.faq.title),
      ) ?? null;
    await vi.waitFor(() => expect(faqRow()).not.toBeNull());
    await app.click(faqRow());
    expect(app.router.state.location.pathname).toBe('/profile/faq');
    await vi.waitFor(() => expect(trigger(app, 'Как оформить заказ?')).not.toBeNull());
    const back = [...(pane(app)?.querySelectorAll('button') ?? [])].find(
      (element) => element.getAttribute('aria-label') === 'Назад',
    );
    await app.click(back ?? null);
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe('/profile'));
  });

  it('загрузка — скелетоны карточек, список занят', async () => {
    const app = await renderApp('/profile/faq', {
      boot: boot(),
      api: () => new Promise(() => undefined),
    });
    await vi.waitFor(() =>
      expect(pane(app)?.querySelector('[aria-busy="true"]')?.children.length).toBe(5),
    );
    expect(trigger(app, 'Как оформить заказ?')).toBeNull();
  });

  it('не загрузился — текст ошибки; пустой — заглушка', async () => {
    const failed = await renderApp('/profile/faq', {
      boot: boot(),
      api: () => {
        throw new ApiError(503, undefined, 'недоступен');
      },
    });
    await vi.waitFor(() => expect(pane(failed)?.textContent).toContain(STATE_TEXTS.loadError));
    unmountAll();

    const empty = await renderApp('/profile/faq', { boot: boot(), api: () => ({ items: [] }) });
    await vi.waitFor(() => expect(pane(empty)?.textContent).toContain(STATE_TEXTS.faqEmpty));
  });
});
