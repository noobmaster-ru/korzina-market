// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { HotBadge } from '../src/misc/HotBadge.tsx';

afterEach(cleanup);

describe('HotBadge', () => {
  it('md по умолчанию: «Hot», recipe-hot, пламя 14 скрыто от скринридера', () => {
    render(<HotBadge data-testid="hot">Hot</HotBadge>);
    const badge = screen.getByTestId('hot');
    expect(badge.textContent).toBe('Hot');
    expect(badge.dataset.size).toBe('md');
    expect(badge.className).toContain('recipe-hot');
    expect(badge.className).toContain('h-[25.33px]');
    const svg = badge.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe('14');
    expect(svg?.getAttribute('stroke-width')).toBe('2');
  });

  it('sm — карусель «Горячих»: h 21, пламя 12 (icons.hot)', () => {
    render(
      <HotBadge size="sm" data-testid="hot">
        Hot
      </HotBadge>,
    );
    const badge = screen.getByTestId('hot');
    expect(badge.dataset.size).toBe('sm');
    expect(badge.className).toContain('h-21');
    expect(badge.querySelector('svg')?.getAttribute('width')).toBe('12');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <HotBadge className="absolute top-8 left-8" ref={ref} data-testid="hot">
        Hot
      </HotBadge>,
    );
    const badge = screen.getByTestId('hot');
    expect(ref.current).toBe(badge);
    expect(badge.className).toContain('absolute top-8 left-8');
  });
});
