import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCardSkeleton } from '../src/cards/ProductCard.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { SupplierScreen } from '../src/screens/suppliers/SupplierScreen.tsx';

afterEach(cleanup);

const base = {
  backLabel: 'Назад',
  contacts: { label: 'Контакты поставщика' },
  favorite: { label: 'Избранное', pressed: false },
};

const supplier = {
  name: 'К Б 2А-34 Женская одежда ISMAT',
  description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
  avatarSrc: '/img/avatar.png',
};

describe('SupplierScreen', () => {
  it('шапка, действия и ассортимент [9317]; колбэки — наружу', () => {
    const onBack = vi.fn();
    const onContacts = vi.fn();
    const onFavorite = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <SupplierScreen
        ref={ref}
        {...base}
        supplier={supplier}
        onBack={onBack}
        contacts={{ label: 'Контакты поставщика', onClick: onContacts }}
        favorite={{ label: 'Избранное', pressed: false, onClick: onFavorite }}
      >
        <div data-testid="card" />
      </SupplierScreen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: supplier.name })).toBeTruthy();
    expect(screen.getByText(supplier.description)).toBeTruthy();
    expect(screen.getByTestId('card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    fireEvent.click(screen.getByRole('button', { name: 'Контакты поставщика' }));
    fireEvent.click(screen.getByRole('button', { name: 'Избранное', pressed: false }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onContacts).toHaveBeenCalledOnce();
    expect(onFavorite).toHaveBeenCalledOnce();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('в избранном — «Избранное» нажата', () => {
    render(
      <SupplierScreen
        {...base}
        supplier={supplier}
        favorite={{ label: 'Избранное', pressed: true }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Избранное', pressed: true })).toBeTruthy();
  });

  it('загрузка — скелетон шапки с «Назад», действия доступны сразу', () => {
    const { container } = render(
      <SupplierScreen {...base} busy>
        <ProductCardSkeleton />
      </SupplierScreen>,
    );
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Контакты поставщика' })).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('товаров нет — текст вместо сетки, шапка и действия остаются', () => {
    render(<SupplierScreen {...base} supplier={supplier} productsStateText="Товаров нет." />);
    expect(screen.getByText('Товаров нет.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: supplier.name })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Избранное' })).toBeTruthy();
  });

  it('текст состояния — вместо страницы, «Назад» остаётся', () => {
    const onBack = vi.fn();
    render(<SupplierScreen {...base} onBack={onBack} stateText="Поставщик не найден." />);
    expect(screen.getByText('Поставщик не найден.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Контакты поставщика' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
