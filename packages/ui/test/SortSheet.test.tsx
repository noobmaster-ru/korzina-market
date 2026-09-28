// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SortOption, SortSheet, type SortValue } from '../src/sheets/SortSheet.tsx';

afterEach(cleanup);

const OPTIONS: SortOption[] = [
  { value: 'price_asc', label: 'Дешевле' },
  { value: 'price_desc', label: 'Дороже' },
  { value: 'new', label: 'Новинки' },
];

describe('SortSheet', () => {
  it('радио-группа с именем из заголовка; выбран пункт value, значения — sort API', async () => {
    render(
      <SortSheet
        defaultOpen
        title="Какие товары показать сначала"
        options={OPTIONS}
        value="new"
        onValueChange={() => {}}
      />,
    );
    const group = await screen.findByRole('radiogroup', { name: 'Какие товары показать сначала' });
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((radio) => radio.value)).toEqual(['price_asc', 'price_desc', 'new']);
    expect(radios.map((radio) => radio.checked)).toEqual([false, false, true]);
    expect(within(group).getByRole('radio', { name: 'Новинки' })).toBe(radios[2]);
    // Одна группа: общий name.
    expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
  });

  it('нажатие строки выбирает пункт: onValueChange(value)', async () => {
    const onValueChange = vi.fn();
    render(
      <SortSheet
        defaultOpen
        title="Какие товары показать сначала"
        options={OPTIONS}
        value="new"
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(await screen.findByText('Дешевле'));
    expect(onValueChange).toHaveBeenCalledWith('price_asc');
  });

  it('управляемый выбор: кружок Radio переключается вместе с radio', async () => {
    function Controlled() {
      const [value, setValue] = useState<SortValue>('price_asc');
      return (
        <SortSheet
          defaultOpen
          title="Какие товары показать сначала"
          options={OPTIONS}
          value={value}
          onValueChange={setValue}
        />
      );
    }
    render(<Controlled />);
    fireEvent.click(await screen.findByText('Дороже'));
    const radio = screen.getByRole('radio', { name: 'Дороже' }) as HTMLInputElement;
    expect(radio.checked).toBe(true);
    const row = radio.closest('label') as HTMLElement;
    expect(row.querySelector('[data-state]')?.getAttribute('data-state')).toBe('on');
  });
});
