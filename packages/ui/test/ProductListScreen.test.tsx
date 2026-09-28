import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCardSkeleton } from '../src/cards/ProductCard.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { ProductListScreen } from '../src/screens/catalog/ProductListScreen.tsx';

afterEach(cleanup);

const props = { title: 'Акции', backLabel: 'Назад' };

describe('ProductListScreen', () => {
  it('шапка [9300, 9318]: h1, «назад» и сортировка — наружу; карточки — в сетке', () => {
    const onBack = vi.fn();
    const onSort = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <ProductListScreen
        ref={ref}
        {...props}
        onBack={onBack}
        sort={{ 'aria-label': 'Сортировка', onClick: onSort }}
        footer={<i>Ещё</i>}
      >
        <span>Костюм</span>
        <span>Кофта</span>
      </ProductListScreen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Акции' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Сортировка' }));
    expect(onSort).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Костюм',
      'Кофта',
    ]);
    expect(screen.getByText('Ещё')).toBeTruthy();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('загрузка — aria-busy у сетки', () => {
    const { container } = render(
      <ProductListScreen {...props} sort={{ 'aria-label': 'Сортировка' }} busy>
        <ProductCardSkeleton />
      </ProductListScreen>,
    );
    expect(container.querySelector('ul[aria-busy="true"]')).toBeTruthy();
  });

  it('текст состояния — вместо сетки и подвала', () => {
    render(
      <ProductListScreen
        {...props}
        sort={{ 'aria-label': 'Сортировка' }}
        stateText="В этом разделе пока нет товаров."
        footer={<i>Ещё</i>}
      />,
    );
    expect(screen.getByText('В этом разделе пока нет товаров.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText('Ещё')).toBeNull();
  });
});
