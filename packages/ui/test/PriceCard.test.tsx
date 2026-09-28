// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceCard } from '../src/cards/PriceCard.tsx';

afterEach(cleanup);

describe('PriceCard', () => {
  it('цена — price-lg, text-primary, cap-обрезка; карточка 354×60', () => {
    const { container } = render(<PriceCard>1 700 ₽</PriceCard>);
    const price = screen.getByText('1 700 ₽');
    expect(price.className).toContain('type-price-lg');
    expect(price.className).toContain('text-text-primary');
    expect(price.className).toContain('trim-cap');
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('w-354');
    expect(root.className).toContain('h-60');
    // Галерея лежит выше карточки — своего z-index у карточки нет.
    expect(root.className).not.toMatch(/\bz-/);
  });

  it('ref, className и атрибуты пробрасываются', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <PriceCard ref={ref} className="mt-10" aria-label="Цена">
        500 ₽
      </PriceCard>,
    );
    const root = container.firstElementChild as HTMLDivElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('mt-10');
    expect(root.getAttribute('aria-label')).toBe('Цена');
  });
});
