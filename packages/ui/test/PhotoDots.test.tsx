// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PhotoDots } from '../src/cards/PhotoDots.tsx';

afterEach(cleanup);

function dots(container: HTMLElement) {
  return [...container.querySelectorAll('[data-state]')] as HTMLElement[];
}

describe('PhotoDots', () => {
  it('точка на каждое фото, текущая — on; скрыт от скринридера', () => {
    const { container } = render(<PhotoDots count={5} index={1} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.dataset.size).toBe('sm');
    const items = dots(container);
    expect(items).toHaveLength(5);
    expect(items.map((d) => d.dataset.state)).toEqual(['off', 'on', 'off', 'off', 'off']);
    expect(items[1]?.className).toContain('bg-dots-active');
    expect(items[0]?.className).toContain('bg-dots-inactive');
  });

  it('размеры: sm — точка 6 и текущая 13×6, xs — пилюля 68, lg — точка 7 и текущая 17×8', () => {
    const { container, rerender } = render(<PhotoDots count={3} index={0} />);
    expect(dots(container)[1]?.className).toContain('size-6');
    expect(dots(container)[0]?.className).toContain('w-13');

    rerender(<PhotoDots count={4} index={0} size="xs" />);
    expect((container.firstElementChild as HTMLElement).className).toContain('w-68');
    expect(dots(container)[1]?.className).toContain('size-5');

    rerender(<PhotoDots count={5} index={1} size="lg" />);
    expect((container.firstElementChild as HTMLElement).dataset.size).toBe('lg');
    // Высота 30 (9301: 563,67–593,67), а не 29 из §12.6.
    expect((container.firstElementChild as HTMLElement).className).toContain('h-30');
    expect(dots(container)[0]?.className).toContain('size-7');
    expect(dots(container)[1]?.className).toContain('w-17');
  });

  it('пилюля: рамка и блик 1 px сверху цвета рамки; sm — высота 23,33', () => {
    const { container } = render(<PhotoDots count={5} index={0} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('border-dots-pill-border');
    expect(root.className).toContain('inset-shadow-dots-pill');
    expect(root.className).toContain('h-[23.33px]');
  });

  it('индекс за пределами — прижимается к краю; меньше двух фото — ничего', () => {
    const { container, rerender } = render(<PhotoDots count={3} index={7} />);
    expect(dots(container).map((d) => d.dataset.state)).toEqual(['off', 'off', 'on']);
    rerender(<PhotoDots count={1} index={0} />);
    expect(container.firstElementChild).toBeNull();
  });

  it('ref, className и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <PhotoDots count={2} index={0} ref={ref} className="absolute right-8" data-testid="d" />,
    );
    const root = container.firstElementChild as HTMLDivElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('absolute right-8');
    expect(root.dataset.testid).toBe('d');
  });
});
