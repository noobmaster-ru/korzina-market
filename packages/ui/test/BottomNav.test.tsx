import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BottomNav, type BottomNavTab } from '../src/navigation/BottomNav.tsx';

afterEach(cleanup);

const LABELS: Record<BottomNavTab, string> = {
  catalog: 'Каталог',
  home: 'Главная',
  favorites: 'Избранное',
  profile: 'Профиль',
};

describe('BottomNav', () => {
  it('nav с четырьмя кнопками по порядку: каталог, главная, избранное, профиль', () => {
    render(<BottomNav active="home" favoritesCount={0} labels={LABELS} aria-label="Навигация" />);
    const nav = screen.getByRole('navigation', { name: 'Навигация' });
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Каталог',
      'Главная',
      'Избранное',
      'Профиль',
    ]);
    expect(nav.contains(buttons[0] as Node)).toBe(true);
    for (const button of buttons) {
      expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(button.querySelector('svg')?.getAttribute('width')).toBe('28');
    }
  });

  it('активный таб — aria-current="page" и recipe-nav-active, остальные — без', () => {
    render(<BottomNav active="favorites" favoritesCount={0} labels={LABELS} />);
    const active = screen.getByRole('button', { name: 'Избранное' });
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(active.className).toContain('recipe-nav-active');
    const home = screen.getByRole('button', { name: 'Главная' });
    expect(home.hasAttribute('aria-current')).toBe(false);
    expect(home.className).toContain('text-icon-nav');
  });

  it('бейдж на сердце показывает число избранного и описывает кнопку для скринридера', () => {
    render(<BottomNav active="home" favoritesCount={4} labels={LABELS} />);
    const favorites = screen.getByRole('button', { name: 'Избранное', description: '4' });
    const badge = favorites.querySelector('[data-variant="nav"]');
    expect(badge?.textContent).toBe('4');
    const catalog = screen.getByRole('button', { name: 'Каталог' });
    expect(catalog.querySelector('[data-variant]')).toBeNull();
    expect(catalog.hasAttribute('aria-describedby')).toBe(false);
  });

  it('onSelect получает таб', () => {
    const onSelect = vi.fn();
    render(<BottomNav active="home" favoritesCount={0} labels={LABELS} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Профиль' }));
    expect(onSelect).toHaveBeenCalledWith('profile');
  });

  it('bottom 16 по умолчанию, bottomOffset для клавиатуры; className, ref — на nav', () => {
    const ref = createRef<HTMLElement>();
    const { rerender } = render(
      <BottomNav active="home" favoritesCount={0} labels={LABELS} className="ml-0" ref={ref} />,
    );
    const nav = screen.getByRole('navigation');
    expect(ref.current).toBe(nav);
    expect(nav.style.bottom).toBe('16px');
    expect(nav.className).toContain('ml-0');
    expect(nav.className).toContain('z-nav');
    rerender(<BottomNav active="home" favoritesCount={0} labels={LABELS} bottomOffset={352} />);
    expect(screen.getByRole('navigation').style.bottom).toBe('352px');
  });
});
