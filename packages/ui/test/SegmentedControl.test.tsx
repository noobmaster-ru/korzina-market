// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentedControl, type SegmentedOption } from '../src/controls/SegmentedControl.tsx';

afterEach(cleanup);

type Currency = 'RUB' | 'KZT';
const OPTIONS = [
  { value: 'RUB', label: 'RUB', symbol: '₽' },
  { value: 'KZT', label: 'KZT', symbol: '₸' },
] as const satisfies readonly [SegmentedOption<Currency>, SegmentedOption<Currency>];

describe('SegmentedControl', () => {
  it('radiogroup с именем; сегменты — radio, выбранный aria-checked и в порядке Tab', () => {
    render(<SegmentedControl options={OPTIONS} value="RUB" aria-label="Валюта товаров" />);
    const group = screen.getByRole('radiogroup', { name: 'Валюта товаров' });
    expect(group.className).toContain('border-segment-border');
    const rub = screen.getByRole('radio', { name: 'RUB' });
    const kzt = screen.getByRole('radio', { name: 'KZT' });
    expect(rub.getAttribute('aria-checked')).toBe('true');
    expect(kzt.getAttribute('aria-checked')).toBe('false');
    expect(rub.tabIndex).toBe(0);
    expect(kzt.tabIndex).toBe(-1);
    expect(rub.className).toContain('text-accent-text');
    expect(kzt.className).toContain('text-text-muted-2');
  });

  it('знак валюты скрыт от скринридера, доступное имя — подпись', () => {
    render(<SegmentedControl options={OPTIONS} value="RUB" aria-label="Валюта" />);
    const symbol = screen.getByText('₽');
    expect(symbol.getAttribute('aria-hidden')).toBe('true');
  });

  it('клик по невыбранному сегменту меняет значение, по выбранному — нет', () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        options={OPTIONS}
        value="RUB"
        onValueChange={onValueChange}
        aria-label="Валюта"
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'RUB' }));
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'KZT' }));
    expect(onValueChange).toHaveBeenCalledWith('KZT');
  });

  it('стрелки двигают выбор и фокус по кругу', () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        options={OPTIONS}
        value="RUB"
        onValueChange={onValueChange}
        aria-label="Валюта"
      />,
    );
    const rub = screen.getByRole('radio', { name: 'RUB' });
    fireEvent.keyDown(rub, { key: 'ArrowRight' });
    expect(onValueChange).toHaveBeenLastCalledWith('KZT');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'KZT' }));
    fireEvent.keyDown(rub, { key: 'ArrowLeft' });
    expect(onValueChange).toHaveBeenLastCalledWith('KZT');
  });

  it('ползунок сдвигается во второй сегмент на 61 + 3', () => {
    const { container } = render(
      <SegmentedControl options={OPTIONS} value="KZT" aria-label="Валюта" />,
    );
    const thumb = container.querySelector<HTMLElement>('[aria-hidden="true"].absolute');
    expect(thumb?.style.transform).toBe('translateX(64px)');
    expect(thumb?.className).toContain('bg-segment-thumb');
    expect(thumb?.className).toContain('motion-reduce:transition-none');
  });

  it('disabled: сегменты недоступны; ref и className пробрасываются на группу', () => {
    const onValueChange = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <SegmentedControl
        options={OPTIONS}
        value="RUB"
        disabled
        onValueChange={onValueChange}
        aria-label="Валюта"
        className="ml-10"
        ref={ref}
      />,
    );
    const group = screen.getByRole('radiogroup');
    expect(ref.current).toBe(group);
    expect(group.className).toContain('ml-10');
    expect(group.getAttribute('aria-disabled')).toBe('true');
    const kzt = screen.getByRole('radio', { name: 'KZT' }) as HTMLButtonElement;
    expect(kzt.disabled).toBe(true);
    fireEvent.click(kzt);
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
