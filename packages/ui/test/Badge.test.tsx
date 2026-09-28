// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge } from '../src/misc/Badge.tsx';

afterEach(cleanup);

describe('Badge', () => {
  it('выводит число как есть, в том числе 0 и больше 99', () => {
    render(
      <>
        <Badge variant="nav" count={0} data-testid="zero" />
        <Badge variant="nav" count={4} data-testid="four" />
        <Badge variant="nav" count={120} data-testid="big" />
      </>,
    );
    expect(screen.getByTestId('zero').textContent).toBe('0');
    expect(screen.getByTestId('four').textContent).toBe('4');
    expect(screen.getByTestId('big').textContent).toBe('120');
  });

  it('варианты: nav — Ø19 с recipe-badge, tab — h 24, hero — белая пилюля с кольцом', () => {
    render(
      <>
        <Badge variant="nav" count={0} data-testid="nav" />
        <Badge variant="tab" count={2} data-testid="tab" />
        <Badge variant="hero" count={0} data-testid="hero" />
      </>,
    );
    const nav = screen.getByTestId('nav');
    expect(nav.dataset.variant).toBe('nav');
    expect(nav.className).toContain('h-19');
    expect(nav.className).toContain('recipe-badge');
    expect(nav.className).toContain('type-nav-badge');

    const tab = screen.getByTestId('tab');
    expect(tab.dataset.variant).toBe('tab');
    expect(tab.className).toContain('h-24');

    const hero = screen.getByTestId('hero');
    expect(hero.dataset.variant).toBe('hero');
    expect(hero.className).toContain('bg-hero-counter-bg');
    expect(hero.className).toContain('text-hero-counter-fg');
  });

  it('tab: активный и неактивный отличаются цветом цифры, data-state только у tab', () => {
    render(
      <>
        <Badge variant="tab" count={2} active data-testid="active" />
        <Badge variant="tab" count={2} data-testid="inactive" />
        <Badge variant="nav" count={2} active data-testid="nav" />
      </>,
    );
    const active = screen.getByTestId('active');
    const inactive = screen.getByTestId('inactive');
    expect(active.dataset.state).toBe('active');
    expect(inactive.dataset.state).toBe('inactive');
    // Цвет цифры задают рецепты: у активного — `accent`, у неактивного — `counter-tab-fg`.
    expect(active.className).toContain('recipe-counter-tab-active');
    expect(inactive.className).toContain('recipe-counter-tab-inactive');
    expect(active.className).toContain('type-counter-tab');
    expect(screen.getByTestId('nav').dataset.state).toBeUndefined();
  });

  it('className, ref и aria-атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <Badge
        variant="nav"
        count={3}
        className="absolute top-0 left-25"
        aria-label="В избранном: 3"
        ref={ref}
      />,
    );
    const badge = screen.getByLabelText('В избранном: 3');
    expect(ref.current).toBe(badge);
    expect(badge.className).toContain('absolute top-0 left-25');
  });
});
