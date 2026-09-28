import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductGallerySkeleton } from '../src/cards/ProductGallery.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { ProductScreen } from '../src/screens/product/ProductScreen.tsx';

afterEach(cleanup);

const supplier = {
  label: 'Поставщик',
  name: 'Женская и мужская одежда',
  contactsLabel: 'Контакты поставщика',
  assortmentLabel: 'Ассортимент поставщика',
};

const base = {
  title: 'Рубашка',
  backLabel: 'Назад',
  favorite: { pressed: false, 'aria-label': 'В избранное' },
  gallery: <div data-testid="gallery" />,
};

describe('ProductScreen', () => {
  it('шапка B, цена, описание, поставщик [9301, 9302]; колбэки — наружу', () => {
    const onBack = vi.fn();
    const onFavorite = vi.fn();
    const onContacts = vi.fn();
    const onAssortment = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <ProductScreen
        ref={ref}
        {...base}
        onBack={onBack}
        favorite={{ pressed: false, 'aria-label': 'В избранное', onClick: onFavorite }}
        price="1 700 ₽"
        description={{ label: 'Описание', text: 'Единый размер 48-50-52-54-56' }}
        supplier={{ ...supplier, onContacts, onAssortment }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Рубашка' })).toBeTruthy();
    expect(screen.getByTestId('gallery')).toBeTruthy();
    expect(screen.getByText('1 700 ₽')).toBeTruthy();
    expect(screen.getByText('Единый размер 48-50-52-54-56')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    fireEvent.click(screen.getByRole('button', { name: 'В избранное', pressed: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Контакты поставщика' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ассортимент поставщика' }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onFavorite).toHaveBeenCalledOnce();
    expect(onContacts).toHaveBeenCalledOnce();
    expect(onAssortment).toHaveBeenCalledOnce();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('в избранном — сердце нажато; старая цена зачёркнута рядом с ценой', () => {
    render(
      <ProductScreen
        {...base}
        favorite={{ pressed: true, 'aria-label': 'В избранное' }}
        price="999 ₽"
        oldPrice="1 500 ₽"
      />,
    );
    expect(screen.getByRole('button', { name: 'В избранное', pressed: true })).toBeTruthy();
    expect(screen.getByText('1 500 ₽').tagName).toBe('S');
  });

  it('загрузка — скелетоны вместо цены, без описания и поставщика', () => {
    const { container } = render(
      <ProductScreen {...base} title="" gallery={<ProductGallerySkeleton />} />,
    );
    expect(container.querySelectorAll('[data-variant="loading"]').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: 'Контакты поставщика' })).toBeNull();
  });

  it('текст состояния — вместо страницы, шапка с «назад» остаётся', () => {
    render(<ProductScreen {...base} title="" stateText="Товар не найден." />);
    expect(screen.getByText('Товар не найден.')).toBeTruthy();
    expect(screen.queryByTestId('gallery')).toBeNull();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy();
  });
});
