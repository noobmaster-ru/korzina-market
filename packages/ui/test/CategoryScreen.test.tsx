import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SubcategoryRow } from '../src/cards/SubcategoryList.tsx';
import { CategoryScreen } from '../src/screens/catalog/CategoryScreen.tsx';

afterEach(cleanup);

const props = { search: { placeholder: 'Поиск' }, title: 'Женщинам', backLabel: 'Назад' };

describe('CategoryScreen', () => {
  it('подкатегории [9299]: заголовок h1, «назад» и строки — наружу', () => {
    const onBack = vi.fn();
    const onAll = vi.fn();
    render(
      <CategoryScreen
        {...props}
        onBack={onBack}
        content={{
          mode: 'list',
          rows: [
            <SubcategoryRow key="all" variant="all" onClick={onAll}>
              Все товары
            </SubcategoryRow>,
            <SubcategoryRow key="b">Блузки и рубашки</SubcategoryRow>,
          ],
        }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Женщинам' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Все товары' }));
    expect(onAll).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('текст состояния — вместо списка, шапка остаётся', () => {
    render(
      <CategoryScreen
        {...props}
        content={{ mode: 'list', rows: null, stateText: 'Не удалось загрузить.' }}
      />,
    );
    expect(screen.getByText('Не удалось загрузить.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy();
  });

  it('поиск на месте — выдача вместо списка, шапка с «назад» остаётся', () => {
    render(
      <CategoryScreen
        {...props}
        content={{ mode: 'search', results: [<span key="r">Платье</span>] }}
      />,
    );
    expect(screen.getByRole('listitem').textContent).toBe('Платье');
    expect(screen.queryByRole('button', { name: 'Все товары' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Женщинам' })).toBeTruthy();
  });
});
