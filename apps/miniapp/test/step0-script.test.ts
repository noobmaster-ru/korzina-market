import { bootstrapRoute, tmaAuthorization } from '@tema/contracts';
import { telegramColors } from '@tema/ui-tokens';
import { describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';

// Инлайн-скрипт шага 0 (§5.2) — ровно тот текст, что уходит в браузер.
const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
const step0 = inlineScripts[0] ?? '';

type FakeWindow = Record<string, unknown>;

/** Выполняет скрипт с подставным window (изолированно от happy-dom). */
function run(win: FakeWindow): void {
  new Function('window', step0)(win);
}

/** Окно верхнего уровня: self === top, как в нативных клиентах и обычном браузере. */
function topLevel(extra: FakeWindow = {}): FakeWindow {
  const win: FakeWindow = { ...extra };
  win.self = win;
  win.top = win;
  win.parent = win;
  return win;
}

// Формат сообщений — как в @tma.js/bridge 2.3 (postEvent): для прокси вторым аргументом
// идёт JSON.stringify(eventData), для notify и postMessage — {eventType, eventData}.
const HEADER = JSON.stringify({ color: telegramColors.header });
const HEADER_MESSAGE = JSON.stringify({
  eventType: 'web_app_set_header_color',
  eventData: { color: telegramColors.header },
});
const READY_MESSAGE = JSON.stringify({ eventType: 'web_app_ready' });

describe('index.html: шаг 0 §5.2', () => {
  it('в <head> ровно один инлайн-скрипт', () => {
    expect(inlineScripts).toHaveLength(1);
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('</head>'));
  });

  it('iOS / Android: TelegramWebviewProxy.postEvent', () => {
    const postEvent = vi.fn();
    run(topLevel({ TelegramWebviewProxy: { postEvent } }));

    expect(postEvent.mock.calls).toEqual([
      ['web_app_set_header_color', HEADER],
      ['web_app_ready', undefined],
    ]);
  });

  it('Desktop: window.external.notify', () => {
    const notify = vi.fn();
    run(topLevel({ external: { notify } }));

    expect(notify.mock.calls).toEqual([[HEADER_MESSAGE], [READY_MESSAGE]]);
  });

  it('Web A / K (iframe): parent.postMessage на origin Telegram Web', () => {
    const postMessage = vi.fn();
    const win: FakeWindow = { top: {}, parent: { postMessage } };
    win.self = win;
    run(win);

    expect(postMessage.mock.calls).toEqual([
      [HEADER_MESSAGE, 'https://web.telegram.org'],
      [READY_MESSAGE, 'https://web.telegram.org'],
    ]);
  });

  it('iframe с запретом доступа к top (cross-origin) — тоже Web', () => {
    const postMessage = vi.fn();
    const win: FakeWindow = { parent: { postMessage } };
    win.self = win;
    Object.defineProperty(win, 'top', {
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError');
      },
    });
    run(win);

    expect(postMessage).toHaveBeenCalledTimes(2);
  });

  it('iframe важнее прокси — тот же приоритет, что в tma.js', () => {
    const postMessage = vi.fn();
    const postEvent = vi.fn();
    const win: FakeWindow = {
      top: {},
      parent: { postMessage },
      TelegramWebviewProxy: { postEvent },
    };
    win.self = win;
    run(win);

    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postEvent).not.toHaveBeenCalled();
  });

  it('вне Telegram ничего не отправляет и не падает', () => {
    const win = topLevel({ external: {} });
    expect(() => run(win)).not.toThrow();
    expect(win.__temaStep0).toBe(true);
  });

  it('идемпотентен: повторный запуск ничего не шлёт', () => {
    const postEvent = vi.fn();
    const win = topLevel({ TelegramWebviewProxy: { postEvent } });
    run(win);
    run(win);

    expect(postEvent).toHaveBeenCalledTimes(2);
  });

  it('сбой транспорта не ломает страницу, ready всё равно отправляется', () => {
    const postEvent = vi.fn((type: string) => {
      if (type === 'web_app_set_header_color') {
        throw new Error('native bridge error');
      }
    });
    expect(() => run(topLevel({ TelegramWebviewProxy: { postEvent } }))).not.toThrow();
    expect(postEvent).toHaveBeenLastCalledWith('web_app_ready', undefined);
  });
});

describe('index.html: шаг 0 — bootstrap до загрузки JS (§5.3)', () => {
  const INIT_DATA = 'user=%7B%22id%22%3A1%7D&auth_date=1&signature=s&hash=h';
  const hash = (params: Record<string, string>) => `#${new URLSearchParams(params)}`;
  const launch = hash({ tgWebAppData: INIT_DATA, tgWebAppVersion: '9.1', tgWebAppPlatform: 'ios' });

  it('launch params во фрагменте — GET bootstrap с тем же заголовком, что у клиента API', () => {
    const response = new Promise<Response>(() => undefined);
    const fetch = vi.fn(() => response);
    const win = topLevel({ location: { hash: launch }, fetch });
    run(win);

    expect(fetch.mock.calls).toEqual([
      [bootstrapRoute.path, { headers: { Authorization: tmaAuthorization(INIT_DATA) } }],
    ]);
    expect(win.__temaBootstrap).toEqual({ initData: INIT_DATA, response });
  });

  it('фрагмента с initData нет (перезагрузка, dev) — запроса нет', () => {
    const fetch = vi.fn();
    const win = topLevel({ location: { hash: '' }, fetch });
    run(win);
    run(topLevel({ location: { hash: hash({ tgWebAppVersion: '9.1' }) }, fetch }));

    expect(fetch).not.toHaveBeenCalled();
    expect(win.__temaBootstrap).toBeUndefined();
  });

  it('отказ сети не даёт необработанного отклонения', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const win = topLevel({ location: { hash: launch }, fetch });
    run(win);
    // Необработанное отклонение Vitest считает ошибкой прогона.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(win.__temaBootstrap).toBeDefined();
  });

  it('fetch бросил синхронно — страница цела, запрос сделает приложение', () => {
    const fetch = vi.fn(() => {
      throw new TypeError('fetch недоступен');
    });
    const win = topLevel({ location: { hash: launch }, fetch });
    expect(() => run(win)).not.toThrow();
    expect(win.__temaBootstrap).toBeUndefined();
  });
});

describe('index.html: цвета совпадают с @tema/ui-tokens', () => {
  it('хедер — tg-header', () => {
    expect(step0).toContain(`{ color: '${telegramColors.header}' }`);
  });

  it('фон страницы до загрузки CSS — первая точка gradient-page', () => {
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
    expect(style.toLowerCase()).toContain(`background: ${telegramColors.background.toLowerCase()}`);
  });
});
