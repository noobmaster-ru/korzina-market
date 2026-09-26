import { beforeEach, describe, expect, it, vi } from 'vitest';

// Фейковый @tma.js/sdk-react: каждый вызов пишется в журнал, доступность методов настраивается.
const sdk = vi.hoisted(() => {
  const state = {
    calls: [] as string[],
    unavailable: new Set<string>(),
    throwing: new Set<string>(),
    supportsRgb: true,
    initThrows: false,
    viewportMountFails: false,
    /** Клиент не отвечает на запросы safe area и viewport: SDK ждёт до таймаута. */
    viewportMountHangs: false,
    viewportMounted: false,
    rawInitData: 'user=%7B%22id%22%3A1%7D&hash=abc' as string | undefined,
  };

  function format(name: string, args: unknown[]): string {
    const shown = args.filter((arg) => typeof arg === 'string');
    return shown.length ? `${name}(${shown.join(', ')})` : name;
  }

  function method(name: string, impl?: (...args: unknown[]) => unknown) {
    const call = (...args: unknown[]) => {
      state.calls.push(format(name, args));
      if (state.throwing.has(name)) {
        throw new Error(`${name} failed`);
      }
      return impl?.(...args);
    };
    return Object.assign(call, {
      isAvailable: () => !state.unavailable.has(name),
      ifAvailable: (...args: unknown[]) =>
        state.unavailable.has(name) ? { ok: false } : { ok: true, data: call(...args) },
      supports: (option: string) => option === 'rgb' && state.supportsRgb,
    });
  }

  return { state, method };
});

vi.mock('@tma.js/sdk-react', () => {
  const { state, method } = sdk;
  return {
    init: (options: unknown) => {
      state.calls.push(`init(${JSON.stringify(options)})`);
      if (state.initThrows) {
        throw new Error('LaunchParamsRetrieveError');
      }
      return () => {};
    },
    retrieveRawInitData: () => {
      state.calls.push('retrieveRawInitData');
      return state.rawInitData;
    },
    themeParams: { mount: method('themeParams.mount') },
    miniApp: {
      mount: method('miniApp.mount'),
      setHeaderColor: method('miniApp.setHeaderColor'),
      setBgColor: method('miniApp.setBgColor'),
      setBottomBarColor: method('miniApp.setBottomBarColor'),
      ready: method('miniApp.ready'),
    },
    viewport: {
      // Монтирование асинхронное: клиент отвечает событием через какое-то время.
      mount: method('viewport.mount', async (options) => {
        const { timeout } = options as { timeout: number };
        await new Promise((resolve) => setTimeout(resolve, state.viewportMountHangs ? timeout : 5));
        if (state.viewportMountFails || state.viewportMountHangs) {
          throw new Error('TimeoutError');
        }
        state.viewportMounted = true;
        state.calls.push('viewport.mount:done');
      }),
      isMounted: () => state.viewportMounted,
      isCssVarsBound: () => false,
      expand: method('viewport.expand'),
      bindCssVars: method('viewport.bindCssVars'),
    },
    swipeBehavior: {
      mount: method('swipeBehavior.mount'),
      disableVertical: method('swipeBehavior.disableVertical'),
    },
  };
});

const { launchPlatform, mountPlatform } = await import('../src/platform/init.ts');

beforeEach(() => {
  Object.assign(sdk.state, {
    calls: [],
    unavailable: new Set(),
    throwing: new Set(),
    supportsRgb: true,
    initThrows: false,
    viewportMountFails: false,
    viewportMountHangs: false,
    viewportMounted: false,
    rawInitData: 'user=%7B%22id%22%3A1%7D&hash=abc',
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

/** Полный старт, как в main.tsx, но с ожиданием шагов 2–7 — для проверки их результата. */
async function startPlatform() {
  const info = launchPlatform();
  await mountPlatform();
  return info;
}

describe('launchPlatform: шаг 1 PLAN §5.2', () => {
  it('синхронно: init и initData, ответов клиента не ждёт', () => {
    const info = launchPlatform();

    expect(info).toEqual({ inTelegram: true, rawInitData: 'user=%7B%22id%22%3A1%7D&hash=abc' });
    expect(sdk.state.calls).toEqual(['init({"acceptCustomStyles":false})', 'retrieveRawInitData']);
  });

  it('вне Telegram: init() падает — дальше SDK не трогаем, mountPlatform тоже', async () => {
    sdk.state.initThrows = true;

    const info = launchPlatform();
    await mountPlatform();

    expect(info).toEqual({ inTelegram: false, rawInitData: undefined });
    expect(sdk.state.calls).toEqual(['init({"acceptCustomStyles":false})']);
  });

  it('клиент без initData — в Telegram, но без данных для bootstrap', () => {
    sdk.state.rawInitData = undefined;

    expect(launchPlatform()).toEqual({ inTelegram: true, rawInitData: undefined });
  });
});

describe('mountPlatform: шаги 2–7 PLAN §5.2', () => {
  it('вызывает SDK строго по порядку после шага 1', async () => {
    const info = await startPlatform();

    expect(sdk.state.calls).toEqual([
      'init({"acceptCustomStyles":false})',
      'retrieveRawInitData',
      'themeParams.mount',
      'miniApp.mount',
      'viewport.mount',
      'viewport.mount:done',
      'swipeBehavior.mount',
      'miniApp.setHeaderColor(#8CFF8C)',
      'miniApp.setBgColor(#F8FAFE)',
      'miniApp.setBottomBarColor(#EDF1F7)',
      'viewport.expand',
      'viewport.bindCssVars',
      'swipeBehavior.disableVertical',
      'miniApp.ready',
    ]);
    expect(info).toEqual({ inTelegram: true, rawInitData: 'user=%7B%22id%22%3A1%7D&hash=abc' });
  });

  it('клиент молчит: шаги 3–7 ждут таймаута viewport.mount и идут по порядку', async () => {
    sdk.state.viewportMountHangs = true;

    launchPlatform();
    const mounting = mountPlatform({ viewportTimeoutMs: 40 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sdk.state.calls.at(-1)).toBe('viewport.mount');
    expect(sdk.state.calls).not.toContain('miniApp.ready');

    await mounting;
    expect(sdk.state.calls).toEqual([
      'init({"acceptCustomStyles":false})',
      'retrieveRawInitData',
      'themeParams.mount',
      'miniApp.mount',
      'viewport.mount',
      'swipeBehavior.mount',
      'miniApp.setHeaderColor(#8CFF8C)',
      'miniApp.setBgColor(#F8FAFE)',
      'miniApp.setBottomBarColor(#EDF1F7)',
      'viewport.expand',
      'swipeBehavior.disableVertical',
      'miniApp.ready',
    ]);
  });

  it('старый клиент: недоступные шаги пропускаются, ready() всё равно уходит', async () => {
    sdk.state.supportsRgb = false; // < 6.9: цвет хедера только ключом темы
    sdk.state.unavailable = new Set([
      'miniApp.setBottomBarColor', // < 7.10
      'swipeBehavior.mount', // < 7.7
      'swipeBehavior.disableVertical',
    ]);

    await startPlatform();

    expect(sdk.state.calls).not.toContain('miniApp.setHeaderColor(#8CFF8C)');
    expect(sdk.state.calls).not.toContain('miniApp.setBottomBarColor(#EDF1F7)');
    expect(sdk.state.calls).not.toContain('swipeBehavior.disableVertical');
    expect(sdk.state.calls).toContain('miniApp.setBgColor(#F8FAFE)');
    expect(sdk.state.calls.at(-1)).toBe('miniApp.ready');
  });

  it('viewport не смонтировался — CSS-переменные не привязываем (иначе высота 0px)', async () => {
    sdk.state.viewportMountFails = true;

    await startPlatform();

    expect(sdk.state.calls).not.toContain('viewport.bindCssVars');
    expect(sdk.state.calls).toContain('viewport.expand');
    expect(sdk.state.calls.at(-1)).toBe('miniApp.ready');
  });

  it('сбой одного шага не останавливает остальные', async () => {
    sdk.state.throwing = new Set(['miniApp.setBgColor', 'viewport.expand']);

    await startPlatform();

    expect(sdk.state.calls).toContain('miniApp.setBottomBarColor(#EDF1F7)');
    expect(sdk.state.calls).toContain('swipeBehavior.disableVertical');
    expect(sdk.state.calls.at(-1)).toBe('miniApp.ready');
  });

  it('промис не отклоняется, даже если SDK бросает синхронно', async () => {
    sdk.state.throwing = new Set(['viewport.mount']);

    await expect(startPlatform()).resolves.toBeDefined();
    expect(sdk.state.calls.at(-1)).toBe('miniApp.ready');
  });
});
