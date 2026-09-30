// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CategoryOption, CategoryPickerSheet } from '../src/sheets/CategoryPickerSheet.tsx';

afterEach(cleanup);

const CATEGORIES: CategoryOption[] = [
  { id: 'ny', label: 'Новый Год' },
  { id: 'women', label: 'Женщинам' },
  { id: 'men', label: 'Мужчинам' },
];

/** «Сбросить» в шапке [9445]. */
const BUTTONS = {
  resetLabel: 'Сбросить',
  onReset: () => {},
};

describe('CategoryPickerSheet', () => {
  it('шторка «Категории» с подсказкой; чипы — переключатели aria-pressed', async () => {
    render(
      <CategoryPickerSheet
        defaultOpen
        title="Категории"
        subtitle="Можно выбрать несколько"
        categories={CATEGORIES}
        selectedIds={['women']}
        onChange={() => {}}
        {...BUTTONS}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Категории' });
    expect(within(dialog).getByText('Можно выбрать несколько').className).toContain(
      'text-sheet-subtitle',
    );
    expect(within(dialog).getByRole('button', { name: 'Женщинам', pressed: true })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Новый Год', pressed: false })).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);
  });

  it('мультивыбор: onChange с id в порядке каталога; повторное нажатие снимает выбор', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CategoryPickerSheet
        defaultOpen
        title="Категории"
        categories={CATEGORIES}
        selectedIds={['men']}
        onChange={onChange}
        {...BUTTONS}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Новый Год' }));
    expect(onChange).toHaveBeenLastCalledWith(['ny', 'men']);

    rerender(
      <CategoryPickerSheet
        defaultOpen
        title="Категории"
        categories={CATEGORIES}
        selectedIds={['ny', 'men']}
        onChange={onChange}
        {...BUTTONS}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Мужчинам' }));
    expect(onChange).toHaveBeenLastCalledWith(['ny']);
  });

  it('«Сбросить» — в шапке рядом с заголовком, пока что-то выбрано [9445]; «Применить» нет', async () => {
    const onReset = vi.fn();
    const { rerender } = render(
      <CategoryPickerSheet
        defaultOpen
        title="Категории"
        subtitle="1 выбрано"
        categories={CATEGORIES}
        selectedIds={['women']}
        onChange={() => {}}
        {...BUTTONS}
        onReset={onReset}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Категории' });
    const reset = within(dialog).getByRole('button', { name: 'Сбросить' });
    expect(within(dialog).getByRole('list').contains(reset)).toBe(false);
    expect(within(dialog).queryByRole('button', { name: 'Применить' })).toBeNull();
    fireEvent.click(reset);
    expect(onReset).toHaveBeenCalledOnce();

    rerender(
      <CategoryPickerSheet
        defaultOpen
        title="Категории"
        subtitle="Можно выбрать несколько"
        categories={CATEGORIES}
        selectedIds={[]}
        onChange={() => {}}
        {...BUTTONS}
        onReset={onReset}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Сбросить' })).toBeNull();
  });
});
