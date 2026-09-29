import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import type { BootstrapResponse } from '@tema/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect, vi } from 'vitest';
import type { ApiClient, RequestOptions } from '../src/api/client.ts';
import type { Tab } from '../src/navigation/tabs.ts';
import { createAppRouter } from '../src/router.ts';
import { NAV_LABELS } from '../src/texts.ts';

// Приложение целиком (роутер, каркас, экраны) в happy-dom для тестов экранов этапа 3.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type ApiHandler = (path: string, options: RequestOptions) => unknown;

export interface RenderAppOptions {
  /**
   * Ответ bootstrap (или промис — ответ позже); нет — приложение «вне Telegram», bootstrap не
   * выполняется.
   */
  boot?: BootstrapResponse | Promise<BootstrapResponse>;
  /** Ответы остальных запросов по пути; не найдено — исключение (тест упадёт). */
  api?: ApiHandler;
}

const mounted: Root[] = [];

export function unmountAll(): void {
  for (const root of mounted.splice(0)) {
    act(() => root.unmount());
  }
  document.body.innerHTML = '';
}

export async function renderApp(url: string, options: RenderAppOptions = {}) {
  const requests: Array<{ path: string; method: string }> = [];
  const api: ApiClient = {
    bootstrap: vi.fn(async () => {
      if (!options.boot) throw new Error('bootstrap без данных');
      return options.boot;
    }),
    request: async <T,>(path: string, request: RequestOptions = {}) => {
      requests.push({ path, method: request.method ?? 'GET' });
      if (!options.api) throw new Error(`нет ответа для ${path}`);
      return options.api(path, request) as T;
    },
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(
    {
      queryClient,
      api,
      platform: options.boot
        ? { inTelegram: true, rawInitData: 'user=%7B%22id%22%3A1%7D&hash=test' }
        : { inTelegram: false, rawInitData: undefined },
    },
    createMemoryHistory({ initialEntries: [url] }),
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });

  const pane = (tab: Tab) => container.querySelector<HTMLElement>(`[data-tab-pane="${tab}"]`);
  const screen = (tab: Tab) => pane(tab)?.querySelector<HTMLElement>('[data-tab-screen]') ?? null;
  const visible = (tab: Tab) => {
    const element = pane(tab);
    return element !== null && element.style.display !== 'none';
  };
  const navButton = (tab: Tab) => {
    const button = container.querySelector<HTMLButtonElement>(
      `nav button[aria-label="${NAV_LABELS[tab]}"]`,
    );
    if (!button) throw new Error(`нет кнопки таба ${tab}`);
    return button;
  };
  const settle = () =>
    vi.waitFor(() => {
      expect(router.state.status).toBe('idle');
      const active = (['home', 'catalog', 'favorites', 'profile'] as const).find(visible);
      if (active) expect(screen(active)).not.toBeNull();
    });
  const click = async (element: Element | null) => {
    if (!(element instanceof HTMLElement)) throw new Error('нечего нажимать');
    await act(async () => element.click());
    await settle();
  };
  const tap = (tab: Tab) => click(navButton(tab));
  const go = async (to: string, replace = false) => {
    await act(async () => {
      await router.navigate({ href: to, replace });
    });
    await settle();
  };
  /** Текст всего приложения (для поиска строк). */
  const text = () => container.textContent ?? '';

  await settle();
  return {
    router,
    queryClient,
    api,
    requests,
    container,
    pane,
    screen,
    visible,
    navButton,
    tap,
    go,
    click,
    settle,
    text,
  };
}
