import { onlineManager } from '@tanstack/react-query';
import type { BootstrapResponse } from '@tema/contracts';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOOT_SKELETON_ID } from '../src/shell/boot.ts';
import { boot } from './data.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Каркас (этап 3.1, PLAN §5.1): табы на <Activity>, у каждого свой экран и скролл-контейнер,
// нав-бар ведёт в таб туда, где его оставили. Вне Telegram: bootstrap не нужен, бейдж — 0.

afterEach(unmountAll);

const mount = (url: string) => renderApp(url);

describe('каркас: табы и нав-бар (§5.1)', () => {
  it('открывает экран своего таба; нав-бар отмечает таб', async () => {
    const app = await mount('/home');
    expect(app.visible('home')).toBe(true);
    expect(app.screen('home')).not.toBeNull();
    expect(app.pane('catalog')).toBeNull();
    expect(app.navButton('home').getAttribute('aria-current')).toBe('page');
    expect(app.navButton('catalog').getAttribute('aria-current')).toBeNull();
  });

  it('стек открывается в табе из префикса пути', async () => {
    const app = await mount('/favorites/s/7');
    expect(app.visible('favorites')).toBe(true);
    expect(app.navButton('favorites').getAttribute('aria-current')).toBe('page');
  });

  it('ушли из таба — его экран скрыт, но жив; вернулись — тот же экран', async () => {
    const app = await mount('/home');
    const home = app.screen('home');

    await app.go('/catalog/c/1');
    expect(app.visible('catalog')).toBe(true);
    expect(app.visible('home')).toBe(false);
    expect(app.screen('home')).toBe(home);

    await app.tap('home');
    expect(app.router.state.location.pathname).toBe('/home');
    expect(app.visible('home')).toBe(true);
    expect(app.screen('home')).toBe(home);
    expect(app.visible('catalog')).toBe(false);
  });

  it('таб открывается там, где его оставили, с тем же экраном', async () => {
    const app = await mount('/catalog/c/1');
    const category = app.screen('catalog');
    await app.tap('home');
    await app.tap('catalog');
    expect(app.router.state.location.pathname).toBe('/catalog/c/1');
    expect(app.screen('catalog')).toBe(category);
  });

  it('таб, где ещё не были, открывается с корня', async () => {
    const app = await mount('/home');
    await app.tap('profile');
    expect(app.router.state.location.pathname).toBe('/profile');
    expect(app.visible('profile')).toBe(true);
  });

  it('нажатие на активный таб ведёт к его корню — новый экран', async () => {
    const app = await mount('/catalog/c/1');
    const category = app.screen('catalog');
    await app.tap('catalog');
    expect(app.router.state.location.pathname).toBe('/catalog');
    expect(app.screen('catalog')).not.toBe(category);
  });

  it('новый путь в табе — новый экран; search на том же пути — тот же', async () => {
    const app = await mount('/home');
    const home = app.screen('home');
    await app.go('/home?q=abc', true);
    expect(app.screen('home')).toBe(home);

    await app.go('/home/p/1');
    expect(app.screen('home')).not.toBe(home);
  });

  it('шторка не переносится при возврате на таб', async () => {
    const app = await mount('/catalog/p/1?sheet=contacts');
    await app.tap('home');
    await app.tap('catalog');
    expect(app.router.state.location.href).toBe('/catalog/p/1');
  });

  it('«не найдено» скрывает панели, нав-бар остаётся', async () => {
    const app = await mount('/home');
    await app.go('/unknown');
    expect(app.visible('home')).toBe(false);
    expect(app.container.querySelector('nav')).not.toBeNull();
  });
});

describe('скелетон главной из index.html (§5.3, этап 3.9)', () => {
  const addSkeleton = () => {
    const skeleton = document.createElement('div');
    skeleton.id = BOOT_SKELETON_ID;
    document.body.append(skeleton);
  };
  const skeleton = () => document.getElementById(BOOT_SKELETON_ID);

  it('закрывает экран, пока нет данных старта, и уходит вместе с ними', async () => {
    addSkeleton();
    let answer: (data: BootstrapResponse) => void = () => {};
    const app = await renderApp('/home', {
      boot: new Promise<BootstrapResponse>((resolve) => {
        answer = resolve;
      }),
    });
    expect(app.screen('home')).not.toBeNull();
    expect(skeleton()).not.toBeNull();

    await act(async () => answer(boot()));
    await vi.waitFor(() => expect(skeleton()).toBeNull());
  });

  it('без сети (bootstrap на паузе) — уходит: экран без данных, но живой', async () => {
    addSkeleton();
    onlineManager.setOnline(false);
    try {
      const app = await renderApp('/home', { boot: boot() });
      expect(app.api.bootstrap).not.toHaveBeenCalled();
      expect(skeleton()).toBeNull();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('вне Telegram (bootstrap не выполняется) — уходит с первым экраном', async () => {
    addSkeleton();
    const app = await mount('/catalog');
    expect(app.visible('catalog')).toBe(true);
    expect(skeleton()).toBeNull();
  });
});
