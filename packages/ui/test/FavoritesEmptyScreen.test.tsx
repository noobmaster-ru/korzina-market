import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FavoritesEmptyScreen } from '../src/screens/favorites-empty/FavoritesEmptyScreen.tsx';

afterEach(cleanup);

const tabs = [
  { value: 'products', label: 'Товары', count: 0 },
  { value: 'suppliers', label: 'Поставщики', count: 0 },
] as const;

describe('FavoritesEmptyScreen', () => {
  it('поиск, сортировка, табы и пустое состояние; колбэки — наружу', () => {
    const onSort = vi.fn();
    const onTabChange = vi.fn();
    render(
      <FavoritesEmptyScreen
        search={{ placeholder: 'Найти в избранном' }}
        sort={{ 'aria-label': 'Сортировка', onClick: onSort }}
        tabs={tabs}
        tab="products"
        onTabChange={onTabChange}
        tabsLabel="Избранное"
        emptyText="В избранном пока пусто"
      />,
    );
    expect(screen.getByRole('searchbox', { name: 'Найти в избранном' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сортировка' }));
    expect(onSort).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('tab', { name: /Поставщики/ }));
    expect(onTabChange).toHaveBeenCalledWith('suppliers');
    expect(screen.getByText('В избранном пока пусто')).toBeTruthy();
  });

  it('sort={null} — без кнопки сортировки (9322)', () => {
    render(
      <FavoritesEmptyScreen
        search={{ placeholder: 'Найти в избранном' }}
        sort={null}
        tabs={tabs}
        tab="suppliers"
        tabsLabel="Избранное"
        emptyText="В избранном пока пусто"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Сортировка' })).toBeNull();
  });
});
