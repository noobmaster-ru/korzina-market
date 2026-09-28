// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductGrid } from '../src/cards/ProductGrid.tsx';

afterEach(cleanup);

describe('ProductGrid', () => {
  it('список: каждая карточка — пункт, пустые пропускаются', () => {
    render(
      <ProductGrid>
        <span>1</span>
        {null}
        {false}
        <span>2</span>
      </ProductGrid>,
    );
    const list = screen.getByRole('list');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(list.className).toContain('grid-cols-2');
  });

  it('поля 10 по умолчанию, 12 — поиск [9319]', () => {
    const { rerender } = render(
      <ProductGrid>
        <span>1</span>
      </ProductGrid>,
    );
    const list = screen.getByRole('list');
    expect(list.dataset.gutter).toBe('10');
    expect(list.className).toContain('px-10');
    rerender(
      <ProductGrid gutter={12}>
        <span>1</span>
      </ProductGrid>,
    );
    expect(list.dataset.gutter).toBe('12');
    expect(list.className).toContain('px-12');
  });

  it('ref и className пробрасываются', () => {
    const ref = createRef<HTMLUListElement>();
    render(
      <ProductGrid ref={ref} className="pt-16">
        <span>1</span>
      </ProductGrid>,
    );
    expect(ref.current).toBe(screen.getByRole('list'));
    expect(ref.current?.className).toContain('pt-16');
  });
});
