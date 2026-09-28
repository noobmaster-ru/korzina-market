import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SegmentedTab, SegmentedTabs } from '../src/controls/SegmentedTabs.tsx';

afterEach(cleanup);

type Tab = 'products' | 'suppliers';

const TABS = [
  { value: 'products', label: 'Товары', count: 2, panelId: 'panel-products' },
  { value: 'suppliers', label: 'Поставщики', count: 0 },
] as const satisfies readonly [SegmentedTab<Tab>, SegmentedTab<Tab>];

describe('SegmentedTabs', () => {
  it('tablist с двумя tab; счётчик входит в доступное имя', () => {
    render(<SegmentedTabs tabs={TABS} value="products" aria-label="Избранное" />);
    const list = screen.getByRole('tablist', { name: 'Избранное' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(list.contains(tabs[0] as Node)).toBe(true);
    expect(screen.getByRole('tab', { name: 'Товары 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Поставщики 0' })).toBeTruthy();
  });

  it('выбранный таб: aria-selected, tabIndex 0, recipe-primary; второй — -1 и фаска', () => {
    render(<SegmentedTabs tabs={TABS} value="products" />);
    const [active, inactive] = screen.getAllByRole('tab') as HTMLButtonElement[];
    expect(active?.getAttribute('aria-selected')).toBe('true');
    expect(active?.tabIndex).toBe(0);
    expect(active?.className).toContain('recipe-primary');
    expect(active?.getAttribute('aria-controls')).toBe('panel-products');
    expect(inactive?.getAttribute('aria-selected')).toBe('false');
    expect(inactive?.tabIndex).toBe(-1);
    expect(inactive?.className).toContain('bg-tab-inactive');
    expect(inactive?.hasAttribute('aria-controls')).toBe(false);
  });

  it('клик выбирает таб через onValueChange', () => {
    const onValueChange = vi.fn();
    render(<SegmentedTabs tabs={TABS} value="products" onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Поставщики 0' }));
    expect(onValueChange).toHaveBeenCalledWith('suppliers');
  });

  it('стрелки, Home и End переносят фокус и выбор (по кругу)', () => {
    function Controlled() {
      const [value, setValue] = useState<Tab>('products');
      return <SegmentedTabs tabs={TABS} value={value} onValueChange={setValue} />;
    }
    render(<Controlled />);
    const [first, second] = screen.getAllByRole('tab') as HTMLButtonElement[];
    fireEvent.keyDown(first as HTMLButtonElement, { key: 'ArrowRight' });
    expect(second?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second as HTMLButtonElement, { key: 'ArrowRight' });
    expect(first?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(first as HTMLButtonElement, { key: 'End' });
    expect(second?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(second as HTMLButtonElement, { key: 'Home' });
    expect(first?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(first as HTMLButtonElement, { key: 'ArrowLeft' });
    expect(second?.getAttribute('aria-selected')).toBe('true');
  });

  it('другие клавиши не меняют выбор', () => {
    const onValueChange = vi.fn();
    render(<SegmentedTabs tabs={TABS} value="products" onValueChange={onValueChange} />);
    fireEvent.keyDown(screen.getAllByRole('tab')[0] as HTMLButtonElement, { key: 'a' });
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('className, ref и атрибуты — на корень', () => {
    const ref = { current: null as HTMLDivElement | null };
    render(<SegmentedTabs tabs={TABS} value="products" className="mt-14" ref={ref} id="tabs" />);
    const list = screen.getByRole('tablist');
    expect(ref.current).toBe(list);
    expect(list.className).toContain('mt-14');
    expect(list.id).toBe('tabs');
  });
});
