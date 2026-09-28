import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextField } from '../src/controls/TextField.tsx';

afterEach(cleanup);

describe('TextField', () => {
  it('поле email с доступным именем из label; клавиатура и автозаполнение email', () => {
    render(<TextField label="Email для чека" placeholder="you@mail.ru" />);
    const input = screen.getByRole('textbox', { name: 'Email для чека' }) as HTMLInputElement;
    expect(input.type).toBe('email');
    expect(input.getAttribute('autocomplete')).toBe('email');
    expect(input.getAttribute('inputmode')).toBe('email');
    expect(input.placeholder).toBe('you@mail.ru');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('ошибка: aria-invalid и текст ошибки связан через aria-describedby', () => {
    render(<TextField label="Email" error="Проверьте email" aria-describedby="hint" />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids[0]).toBe('hint');
    const error = document.getElementById(ids[1] ?? '');
    expect(error?.textContent).toBe('Проверьте email');
    expect(input.closest('label')?.dataset.invalid).toBe('true');
  });

  it('ввод, ref и атрибуты — на input, className — на корень', () => {
    const onChange = vi.fn();
    const ref = createRef<HTMLInputElement>();
    const { container } = render(
      <TextField label="Email" className="mt-10" name="email" onChange={onChange} ref={ref} />,
    );
    const input = screen.getByRole('textbox', { name: 'Email' });
    fireEvent.change(input, { target: { value: 'a@b.ru' } });
    expect(onChange).toHaveBeenCalledOnce();
    expect(ref.current).toBe(input);
    expect(input.getAttribute('name')).toBe('email');
    expect((container.firstElementChild as HTMLElement).className).toContain('mt-10');
    expect(input.className).not.toContain('mt-10');
  });

  it('disabled', () => {
    render(<TextField label="Email" disabled />);
    expect((screen.getByRole('textbox', { name: 'Email' }) as HTMLInputElement).disabled).toBe(
      true,
    );
  });
});
