// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FilterCard } from '../src/cards/FilterCard.tsx';

afterEach(cleanup);

const TEXTS = {
  label: 'Категории',
  title: 'Все категории',
  subtitle: 'Показаны все поставщики каталога',
  buttonLabel: 'Фильтры',
};

describe('FilterCard', () => {
  it('метка, заголовок (h2), подзаголовок и кнопка «Фильтры» — тексты из пропсов', () => {
    render(<FilterCard {...TEXTS} />);
    expect(screen.getByText('Категории').dataset.variant).toBe('accent');
    expect(screen.getByRole('heading', { level: 2, name: 'Все категории' })).toBeTruthy();
    expect(screen.getByText('Показаны все поставщики каталога')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Фильтры' });
    expect(button.dataset.variant).toBe('filter');
  });

  it('нажатие «Фильтры» — onFiltersClick', () => {
    const onFiltersClick = vi.fn();
    render(<FilterCard {...TEXTS} onFiltersClick={onFiltersClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Фильтры' }));
    expect(onFiltersClick).toHaveBeenCalledOnce();
  });

  it('с выбором [9446]: чипы категорий списком, «Сбросить» последним — onClick', () => {
    const onReset = vi.fn();
    render(
      <FilterCard
        {...TEXTS}
        title="3 выбрано"
        subtitle="Поставщики с товарами выбранных категорий"
        chips={[
          { key: 'ny', label: 'Новый Год' },
          { key: 'kids', label: 'Одежда для детей' },
        ]}
        reset={{ label: 'Сбросить', onClick: onReset }}
      />,
    );
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual(['Новый Год', 'Одежда для детей', 'Сбросить']);
    // Чипы категорий — не кнопки, «Сбросить» — кнопка.
    expect(screen.queryByRole('button', { name: 'Новый Год' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }));
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('без выбора [9314] — чипов нет', () => {
    render(<FilterCard {...TEXTS} />);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('ref, className и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(
      <FilterCard {...TEXTS} ref={ref} className="mt-12" aria-label="Фильтр" />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root.tagName).toBe('SECTION');
    expect(root.className).toContain('mt-12');
    expect(root.getAttribute('aria-label')).toBe('Фильтр');
  });
});
