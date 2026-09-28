import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from '../src/controls/Checkbox.tsx';

afterEach(cleanup);

describe('Checkbox', () => {
  it('нативный чекбокс с подписью; по умолчанию не отмечен; квадрат скрыт от скринридера', () => {
    render(<Checkbox>Согласен</Checkbox>);
    const box = screen.getByRole('checkbox', { name: 'Согласен' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.className).toContain('sr-only');
    expect(box.nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
  });

  it('тап по подписи переключает, onChange вызывается', () => {
    const onChange = vi.fn();
    render(<Checkbox onChange={onChange}>Согласен</Checkbox>);
    fireEvent.click(screen.getByText('Согласен'));
    expect(onChange).toHaveBeenCalledOnce();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('ссылка в подписи доступна как ссылка; имя чекбокса включает её текст', () => {
    render(
      <Checkbox>
        Принимаю <a href="/offer">оферту</a>
      </Checkbox>,
    );
    expect(screen.getByRole('link', { name: 'оферту' }).getAttribute('href')).toBe('/offer');
    expect(screen.getByRole('checkbox', { name: 'Принимаю оферту' })).toBeTruthy();
  });

  it('disabled, ref и атрибуты — на input, className — на label', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <Checkbox disabled name="offer" required className="mt-12" ref={ref}>
        Согласен
      </Checkbox>,
    );
    const box = screen.getByRole('checkbox', { name: 'Согласен' }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.required).toBe(true);
    expect(box.name).toBe('offer');
    expect(ref.current).toBe(box);
    expect(box.closest('label')?.className).toContain('mt-12');
  });
});
