// Хелперы экранных историй: ScreenStory (экран + BottomNav + шторка) и screenVisual.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ScreenStory } from '../src/screens/_layout/ScreenStory.tsx';
import { screenCornerMasks, screenVisual } from '../src/screens/_layout/screen-visual.ts';

afterEach(cleanup);

describe('ScreenStory', () => {
  it('рисует экран, нав-бар с активным табом и бейджем, шторку', () => {
    render(
      <ScreenStory nav={{ active: 'favorites', favoritesCount: 4 }} sheet={<div>шторка</div>}>
        <main>экран</main>
      </ScreenStory>,
    );
    expect(screen.getByRole('main').textContent).toBe('экран');
    const current = screen.getByRole('button', { name: 'Избранное' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('navigation').textContent).toContain('4');
    expect(screen.getByText('шторка')).toBeTruthy();
  });

  it('nav={null} — без нав-бара', () => {
    render(
      <ScreenStory nav={null}>
        <main>экран</main>
      </ScreenStory>,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('screenVisual', () => {
  it('весь кадр: без region и place, маски углов с reason, scrollY из манифеста', () => {
    const visual = screenVisual('9298');
    expect(visual.ref).toBe('9298');
    expect(visual.region).toBeUndefined();
    expect(visual.place).toBeUndefined();
    expect(visual.scrollY).toBe(72.67);
    expect(visual.masks?.every((m) => m.reason)).toBe(true);
    expect(screenVisual('9295').scrollY).toBeUndefined();
    expect(screenVisual('9295', { scrollY: 10 }).scrollY).toBe(10);
  });

  it('углы экрана — симметрично внизу кадра, в пределах 0–390 × 650–718,67', () => {
    const masks = screenCornerMasks();
    for (const m of masks) {
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width).toBeLessThanOrEqual(390.001);
      expect(m.y).toBeGreaterThanOrEqual(650);
      expect(m.y + m.height).toBeLessThanOrEqual(718.67 + 0.001);
    }
    const widest = Math.max(...masks.map((m) => m.width));
    expect(widest).toBeCloseTo(45.67, 1);
  });
});
