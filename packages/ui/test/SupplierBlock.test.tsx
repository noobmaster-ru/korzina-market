// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Heart, MessageCircle } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupplierAction, SupplierActionsCard, SupplierBlock } from '../src/cards/SupplierBlock.tsx';

afterEach(cleanup);

const labels = {
  label: 'Поставщик',
  name: 'Женская и мужская одежда',
  contactsLabel: 'Контакты поставщика',
  assortmentLabel: 'Ассортимент поставщика',
};

describe('SupplierBlock', () => {
  it('метка, имя поставщика до 2 строк и две кнопки с обработчиками', () => {
    const onContacts = vi.fn();
    const onAssortment = vi.fn();
    render(<SupplierBlock {...labels} onContacts={onContacts} onAssortment={onAssortment} />);
    expect(screen.getByText('Поставщик')).toBeTruthy();
    expect(screen.getByText('Женская и мужская одежда').className).toContain('line-clamp-2');
    fireEvent.click(screen.getByRole('button', { name: 'Контакты поставщика' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ассортимент поставщика' }));
    expect(onContacts).toHaveBeenCalledOnce();
    expect(onAssortment).toHaveBeenCalledOnce();
  });

  it('ref и className — на корень section', () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(<SupplierBlock {...labels} ref={ref} className="w-358" />);
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('w-358');
  });
});

describe('SupplierAction', () => {
  it('кнопка type=button, иконка 25 скрыта, подпись — доступное имя', () => {
    render(<SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>);
    const button = screen.getByRole('button', { name: 'Контакты поставщика' });
    expect(button.getAttribute('type')).toBe('button');
    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe('25');
    expect(button.className).toContain('h-67');
  });

  it('«Избранное» — переключатель: pressed → aria-pressed и залитое сердце [9462]', () => {
    const fill = (name: string) =>
      screen.getByRole('button', { name }).querySelector('svg')?.getAttribute('fill');
    const { rerender } = render(
      <SupplierAction icon={Heart} pressed={false}>
        Избранное
      </SupplierAction>,
    );
    expect(screen.getByRole('button', { name: 'Избранное', pressed: false })).toBeTruthy();
    expect(fill('Избранное')).toBe('none');
    rerender(
      <SupplierAction icon={Heart} pressed>
        Избранное
      </SupplierAction>,
    );
    expect(screen.getByRole('button', { name: 'Избранное', pressed: true })).toBeTruthy();
    expect(fill('Избранное')).toBe('currentColor');
    rerender(<SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>);
    const button = screen.getByRole('button', { name: 'Контакты поставщика' });
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(fill('Контакты поставщика')).toBe('none');
  });

  it('disabled: клик не доходит; ref и className пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <SupplierAction icon={Heart} disabled onClick={onClick} ref={ref} className="w-160">
        Избранное
      </SupplierAction>,
    );
    const button = screen.getByRole('button', { name: 'Избранное' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(ref.current).toBe(button);
    expect(button.className).toContain('w-160');
  });
});

describe('SupplierActionsCard', () => {
  it('карточка с кнопками в 2 колонки [9317]', () => {
    const { container } = render(
      <SupplierActionsCard className="mt-12">
        <SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>
        <SupplierAction icon={Heart}>Избранное</SupplierAction>
      </SupplierActionsCard>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('grid-cols-2');
    expect(root.className).toContain('mt-12');
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });
});
