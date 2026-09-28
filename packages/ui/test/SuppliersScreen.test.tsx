import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupplierRow, SupplierRowSkeleton } from '../src/cards/SupplierList.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { SuppliersScreen } from '../src/screens/suppliers/SuppliersScreen.tsx';

afterEach(cleanup);

const filter = {
  label: 'Категории',
  title: 'Все категории',
  subtitle: 'Показаны все поставщики каталога',
  buttonLabel: 'Фильтры',
};

const base = { title: 'Поставщики', backLabel: 'Назад', filter };

describe('SuppliersScreen', () => {
  it('шапка A, карточка фильтра и список [9314]; колбэки — наружу', () => {
    const onBack = vi.fn();
    const onFiltersClick = vi.fn();
    const onOpen = vi.fn();
    const ref = createRef<HTMLDivElement>();
    const listRef = createRef<HTMLUListElement>();
    render(
      <SuppliersScreen
        ref={ref}
        listRef={listRef}
        {...base}
        onBack={onBack}
        filter={{ ...filter, onFiltersClick }}
      >
        <SupplierRow name="VIBESHOP" favorite={false} favoriteLabel="В избранное" onOpen={onOpen} />
      </SuppliersScreen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Поставщики' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Все категории' })).toBeTruthy();
    expect(screen.getByText('Показаны все поставщики каталога')).toBeTruthy();
    expect(screen.getByRole('list')).toBe(listRef.current);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    fireEvent.click(screen.getByRole('button', { name: 'Фильтры' }));
    fireEvent.click(screen.getByRole('button', { name: 'VIBESHOP' }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onFiltersClick).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('загрузка — скелетоны строк, список занят', () => {
    render(
      <SuppliersScreen {...base} busy>
        <SupplierRowSkeleton />
        <SupplierRowSkeleton />
      </SuppliersScreen>,
    );
    expect(screen.getByRole('list').getAttribute('aria-busy')).toBe('true');
  });

  it('подвал — под списком', () => {
    render(
      <SuppliersScreen {...base} footer={<div data-testid="footer" />}>
        <SupplierRow name="VIBESHOP" favorite={false} favoriteLabel="В избранное" />
      </SuppliersScreen>,
    );
    const list = screen.getByRole('list');
    expect(list.nextElementSibling).toBe(screen.getByTestId('footer'));
  });

  it('текст состояния — вместо списка, шапка и фильтр остаются', () => {
    render(<SuppliersScreen {...base} stateText="Поставщиков пока нет." />);
    expect(screen.getByText('Поставщиков пока нет.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Фильтры' })).toBeTruthy();
  });
});
