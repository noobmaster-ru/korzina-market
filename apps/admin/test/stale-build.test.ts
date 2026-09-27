import { describe, expect, it, vi } from 'vitest';
import {
  installStaleBuildReload,
  RELOAD_INTERVAL_MS,
  STALE_BUILD_RELOAD_KEY,
  type StaleBuildWindow,
} from '../src/stale-build.ts';

function fakeWindow(options: { storageThrows?: boolean } = {}) {
  const store = new Map<string, string>();
  const target = new EventTarget();
  const reload = vi.fn();
  const win: StaleBuildWindow = {
    addEventListener: (type, listener) => target.addEventListener(type, listener),
    sessionStorage: {
      getItem: (key) => {
        if (options.storageThrows) throw new DOMException('blocked', 'SecurityError');
        return store.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (options.storageThrows) throw new DOMException('blocked', 'SecurityError');
        store.set(key, value);
      },
    },
    location: { reload },
  };
  const fire = () => target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  return { win, store, reload, fire };
}

describe('устаревшая сборка после деплоя', () => {
  it('чанк прошлой сборки не загрузился — одна перезагрузка, отметка в sessionStorage', () => {
    const { win, store, reload, fire } = fakeWindow();
    let now = 1_000_000;
    installStaleBuildReload(win, () => now);

    fire();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get(STALE_BUILD_RELOAD_KEY)).toBe(String(now));

    // Та же ошибка сразу после перезагрузки — не цикл, ошибка идёт дальше.
    now += 5_000;
    fire();
    expect(reload).toHaveBeenCalledTimes(1);

    // Следующий деплой, позже интервала, — снова перезагрузка.
    now += RELOAD_INTERVAL_MS;
    fire();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('sessionStorage недоступен — без перезагрузки (защиту от цикла не сохранить)', () => {
    const { win, reload, fire } = fakeWindow({ storageThrows: true });
    installStaleBuildReload(win, () => 1_000_000);
    fire();
    expect(reload).not.toHaveBeenCalled();
  });
});
