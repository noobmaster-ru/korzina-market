import type { BootstrapResponse } from '@tema/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type RequestOptions } from '../src/api/client.ts';
import { PROFILE_TEXTS, SETTINGS_TEXTS } from '../src/texts.ts';
import { boot, photo } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// «Профиль» (этап 3.7, PLAN §2.2) [9296]: пользователь, валюта RUB / KZT и курс (§8.5),
// переходы в «Настройки» и FAQ.

afterEach(unmountAll);

type App = Awaited<ReturnType<typeof renderApp>>;

const pane = (app: App) => app.pane('profile');

const radio = (app: App, label: string) =>
  [...(pane(app)?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])].find((element) =>
    element.textContent?.includes(label),
  ) ?? null;

const row = (app: App, title: string) =>
  [...(pane(app)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((element) =>
    element.textContent?.startsWith(title),
  ) ?? null;

const shownCurrency = (app: App) =>
  app.queryClient.getQueryData<BootstrapResponse>(['bootstrap'])?.user.currency;

/** Ответ PATCH /v1/me/settings — сохранённая валюта; тела запросов пишутся в `bodies`. */
function settingsApi(bodies: unknown[]) {
  return (path: string, options: RequestOptions) => {
    if (path === '/api/v1/me/settings' && options.method === 'PATCH') {
      bodies.push(options.body);
      return options.body;
    }
    throw new ApiError(404, 'not_found', `нет ${path}`);
  };
}

describe('профиль [9296]', () => {
  it('имя, @username, чип платформы, курс; выбран RUB', async () => {
    const app = await renderApp('/profile', { boot: boot() });
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain('Dev'));
    expect(pane(app)?.querySelector('h1')?.textContent).toBe(PROFILE_TEXTS.title);
    expect(pane(app)?.textContent).toContain(PROFILE_TEXTS.overline);
    expect(pane(app)?.textContent).toContain('@dev');
    expect(pane(app)?.textContent).toContain(PROFILE_TEXTS.platforms.telegram);
    // Курс из bootstrap (5,94) — два знака, неразрывные пробелы у знаков валют.
    expect(pane(app)?.textContent).toContain('1 ₽ = 5,94 ₸');
    expect(radio(app, 'RUB')?.getAttribute('aria-checked')).toBe('true');
    expect(radio(app, 'KZT')?.disabled).toBe(false);
    // Фото нет — пустая заглушка без <img> (решение заказчика 28.09.2026).
    expect(pane(app)?.querySelector('img')).toBeNull();
    expect(app.requests).toEqual([]);
  });

  it('фото из S3 (пресет avatar, §5.4) — <picture>: AVIF, затем WebP', async () => {
    const app = await renderApp('/profile', { boot: boot({ avatar: photo('avatar') }) });
    await vi.waitFor(() => expect(pane(app)?.querySelector('picture')).not.toBeNull());
    const picture = pane(app)?.querySelector('picture');
    expect(picture?.querySelector('source')?.getAttribute('type')).toBe('image/avif');
    expect(picture?.querySelector('img')?.getAttribute('src')).toBe('/img/avatar@2x');
  });

  it('без @username — чипа нет', async () => {
    const data: BootstrapResponse = boot();
    data.user.identity.username = null;
    const app = await renderApp('/profile', { boot: data });
    await vi.waitFor(() => expect(pane(app)?.textContent).toContain('Dev'));
    expect(pane(app)?.textContent).not.toContain('@');
  });

  it('«Настройки» и «FAQ» открывают свои экраны в табе «Профиль»', async () => {
    const app = await renderApp('/profile', { boot: boot() });
    await vi.waitFor(() => expect(row(app, PROFILE_TEXTS.faq.title)).not.toBeNull());
    await app.click(row(app, PROFILE_TEXTS.settings.title));
    expect(app.router.state.location.pathname).toBe('/profile/settings');
    await app.tap('profile');
    expect(app.router.state.location.pathname).toBe('/profile');
    await vi.waitFor(() => expect(row(app, PROFILE_TEXTS.faq.title)).not.toBeNull());
    await app.click(row(app, PROFILE_TEXTS.faq.title));
    expect(app.router.state.location.pathname).toBe('/profile/faq');
  });

  it('KZT — сразу в данных старта (цены пересчитываются), PATCH /v1/me/settings', async () => {
    const bodies: unknown[] = [];
    const app = await renderApp('/profile', { boot: boot(), api: settingsApi(bodies) });
    // Пока нет данных старта, переключатель недоступен.
    await vi.waitFor(() => expect(radio(app, 'KZT')?.disabled).toBe(false));
    await app.click(radio(app, 'KZT'));
    expect(shownCurrency(app)).toBe('KZT');
    await vi.waitFor(() => expect(radio(app, 'KZT')?.getAttribute('aria-checked')).toBe('true'));
    await vi.waitFor(() => expect(bodies).toEqual([{ currency: 'KZT' }]));
    // Других запросов нет: цены считает клиент по курсу из bootstrap (§8.5).
    expect(app.requests).toEqual([{ path: '/api/v1/me/settings', method: 'PATCH' }]);

    // Обратно — тот же путь; повторное нажатие на выбранный сегмент запроса не шлёт.
    await app.click(radio(app, 'RUB'));
    await app.click(radio(app, 'RUB'));
    await vi.waitFor(() => expect(bodies).toEqual([{ currency: 'KZT' }, { currency: 'RUB' }]));
    expect(shownCurrency(app)).toBe('RUB');
  });

  it('не сохранилось — прежняя валюта и сообщение', async () => {
    const app = await renderApp('/profile', {
      boot: boot(),
      api: () => {
        throw new ApiError(503, undefined, 'недоступен');
      },
    });
    await vi.waitFor(() => expect(radio(app, 'KZT')?.disabled).toBe(false));
    await app.click(radio(app, 'KZT'));
    await vi.waitFor(() => expect(shownCurrency(app)).toBe('RUB'));
    await vi.waitFor(() => expect(radio(app, 'RUB')?.getAttribute('aria-checked')).toBe('true'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(
        PROFILE_TEXTS.currency.saveError,
      ),
    );
  });

  it('курса ещё нет (§8.5) — переключатель недоступен, вместо курса — заглушка', async () => {
    const app = await renderApp('/profile', { boot: { ...boot(), fx: null } });
    await vi.waitFor(() =>
      expect(pane(app)?.textContent).toContain(PROFILE_TEXTS.currency.rateUnavailable),
    );
    expect(radio(app, 'KZT')?.disabled).toBe(true);
    expect(radio(app, 'RUB')?.disabled).toBe(true);
  });

  it('курса нет, а сохранён тенге — показан рубль: он валюта по умолчанию', async () => {
    const app = await renderApp('/profile', { boot: { ...boot({ currency: 'KZT' }), fx: null } });
    await vi.waitFor(() =>
      expect(pane(app)?.textContent).toContain(PROFILE_TEXTS.currency.rateUnavailable),
    );
    expect(radio(app, 'RUB')?.getAttribute('aria-checked')).toBe('true');
  });

  it('«Настройки» (этап 5.6) — шапка с «назад», «назад» ведёт в «Профиль»', async () => {
    const app = await renderApp('/profile', { boot: boot() });
    await vi.waitFor(() => expect(row(app, PROFILE_TEXTS.settings.title)).not.toBeNull());
    await app.click(row(app, PROFILE_TEXTS.settings.title));
    expect(app.router.state.location.pathname).toBe('/profile/settings');
    await vi.waitFor(() =>
      expect(pane(app)?.querySelector('h1')?.textContent).toBe(SETTINGS_TEXTS.title),
    );
    const back = [...(pane(app)?.querySelectorAll('button') ?? [])].find(
      (element) => element.getAttribute('aria-label') === 'Назад',
    );
    await app.click(back ?? null);
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe('/profile'));
  });
});
