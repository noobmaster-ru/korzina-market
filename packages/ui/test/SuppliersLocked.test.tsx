import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupplierScreen } from '../src/screens/suppliers/SupplierScreen.tsx';
import { SuppliersScreen } from '../src/screens/suppliers/SuppliersScreen.tsx';

// Закрытые разделы поставщиков без доступа (решение 5): SubscribeCard вместо содержимого.

afterEach(cleanup);

const locked = {
  title: 'Поставщики доступны по подписке',
  children: 'Оформите подписку, чтобы видеть поставщиков.',
  action: 'Оформить подписку',
};

describe('поставщики без доступа', () => {
  it('SuppliersScreen: карточка подписки вместо фильтра и списка, кнопка — наружу', () => {
    const onSubscribe = vi.fn();
    render(
      <SuppliersScreen
        title="Поставщики"
        backLabel="Назад"
        filter={{
          label: 'Категории',
          title: 'Все категории',
          subtitle: '',
          buttonLabel: 'Фильтры',
        }}
        locked={{ ...locked, onSubscribe }}
      >
        <li>строка</li>
      </SuppliersScreen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Поставщики' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: locked.title })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Фильтры' })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Оформить подписку' }));
    expect(onSubscribe).toHaveBeenCalledOnce();
  });

  it('SupplierScreen: «Назад» и карточка подписки вместо страницы', () => {
    const onSubscribe = vi.fn();
    const onBack = vi.fn();
    render(
      <SupplierScreen
        backLabel="Назад"
        onBack={onBack}
        contacts={{ label: 'Контакты поставщика' }}
        favorite={{ label: 'Избранное', pressed: false }}
        locked={{ ...locked, onSubscribe }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Контакты поставщика' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Оформить подписку' }));
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onSubscribe).toHaveBeenCalledOnce();
    expect(onBack).toHaveBeenCalledOnce();
  });
});
