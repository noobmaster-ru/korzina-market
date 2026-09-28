import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCard } from '../src/cards/ProductCard.tsx';
import { SupplierRow } from '../src/cards/SupplierList.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { FavoritesScreen, type FavoritesTab } from '../src/screens/favorites/FavoritesScreen.tsx';

afterEach(cleanup);

const tabs = [
  { value: 'products', label: 'Товары', count: 2 },
  { value: 'suppliers', label: 'Поставщики', count: 1 },
] as const;

const base = (tab: FavoritesTab) => ({
  search: { placeholder: 'Найти в избранном' },
  sort: { 'aria-label': 'Сортировка' },
  tabs,
  tab,
  tabsLabel: 'Избранное',
});

const card = (name: string) => (
  <ProductCard
    key={name}
    href="#"
    photos={[]}
    price="499 ₽"
    name={name}
    favorite
    favoriteLabel="В избранное"
  />
);

const locked = {
  title: 'Поставщики доступны по подписке',
  children: 'Оформите подписку, чтобы видеть поставщиков.',
  action: 'Оформить подписку',
};

describe('FavoritesScreen', () => {
  it('товары [9321]: поиск, сортировка, табы и сетка в панели таба; колбэки — наружу', () => {
    const onSort = vi.fn();
    const onTabChange = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <FavoritesScreen
        ref={ref}
        {...base('products')}
        sort={{ 'aria-label': 'Сортировка', onClick: onSort }}
        onTabChange={onTabChange}
      >
        {card('Мужской спортивный костюм')}
        {card('Рубашка')}
      </FavoritesScreen>,
    );
    expect(screen.getByRole('searchbox', { name: 'Найти в избранном' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сортировка' }));
    expect(onSort).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('tab', { name: 'Поставщики 1' }));
    expect(onTabChange).toHaveBeenCalledWith('suppliers');

    // Панель — выбранного таба: связана с его кнопкой в обе стороны.
    const panel = screen.getByRole('tabpanel', { name: 'Товары 2' });
    const selected = screen.getByRole('tab', { name: 'Товары 2' });
    expect(selected.getAttribute('aria-controls')).toBe(panel.id);
    expect(screen.getByRole('tab', { name: 'Поставщики 1' }).hasAttribute('aria-controls')).toBe(
      false,
    );
    expect(panel.querySelectorAll('li')).toHaveLength(2);
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('поставщики [9322]: без сортировки, строки в списке, listRef — список', () => {
    const onOpen = vi.fn();
    const listRef = createRef<HTMLUListElement>();
    render(
      <FavoritesScreen {...base('suppliers')} listRef={listRef}>
        <SupplierRow name="VIBESHOP" favorite favoriteLabel="В избранное" onOpen={onOpen} />
      </FavoritesScreen>,
    );
    expect(screen.queryByRole('button', { name: 'Сортировка' })).toBeNull();
    const panel = screen.getByRole('tabpanel', { name: 'Поставщики 1' });
    expect(panel.querySelector('ul')).toBe(listRef.current);
    fireEvent.click(screen.getByRole('button', { name: 'VIBESHOP' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('текст состояния — вместо сетки или списка, поиск и табы остаются', () => {
    const { rerender } = render(
      <FavoritesScreen {...base('products')} stateText="В избранном пока пусто" />,
    );
    expect(screen.getByText('В избранном пока пусто')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('searchbox')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(2);

    rerender(<FavoritesScreen {...base('suppliers')} stateText="Ничего не нашлось." />);
    expect(screen.getByRole('tabpanel').textContent).toBe('Ничего не нашлось.');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('загрузка — сетка или список заняты; подвал — под ними', () => {
    const { rerender } = render(
      <FavoritesScreen {...base('products')} busy footer={<div data-testid="footer" />}>
        {card('Рубашка')}
      </FavoritesScreen>,
    );
    const grid = screen.getByRole('list');
    expect(grid.getAttribute('aria-busy')).toBe('true');
    expect(grid.nextElementSibling).toBe(screen.getByTestId('footer'));

    rerender(
      <FavoritesScreen {...base('suppliers')} busy footer={<div data-testid="footer" />}>
        <SupplierRow name="VIBESHOP" favorite favoriteLabel="В избранное" />
      </FavoritesScreen>,
    );
    const list = screen.getByRole('list');
    expect(list.getAttribute('aria-busy')).toBe('true');
    expect(list.nextElementSibling).toBe(screen.getByTestId('footer'));
  });

  it('поставщики без доступа — карточка подписки вместо списка, кнопка — наружу', () => {
    const onSubscribe = vi.fn();
    render(
      <FavoritesScreen
        {...base('suppliers')}
        locked={{ ...locked, onSubscribe }}
        stateText="В избранном пока пусто"
      >
        <SupplierRow name="VIBESHOP" favorite favoriteLabel="В избранное" />
      </FavoritesScreen>,
    );
    expect(screen.getByRole('heading', { level: 2, name: locked.title })).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText('В избранном пока пусто')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Оформить подписку' }));
    expect(onSubscribe).toHaveBeenCalledOnce();
  });

  it('`locked` — только у поставщиков: на «Товарах» сетка остаётся', () => {
    render(
      <FavoritesScreen {...base('products')} locked={locked}>
        {card('Рубашка')}
      </FavoritesScreen>,
    );
    expect(screen.queryByRole('heading', { name: locked.title })).toBeNull();
    expect(screen.getByRole('list').querySelectorAll('li')).toHaveLength(1);
  });
});
