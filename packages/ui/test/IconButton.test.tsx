import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ArrowLeft, Heart } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IconButton } from '../src/index.ts';

afterEach(cleanup);

describe('IconButton', () => {
  it('кнопка с доступным именем из aria-label; иконка скрыта от скринридера', () => {
    render(<IconButton icon={ArrowLeft} aria-label="Назад" />);
    const button = screen.getByRole('button', { name: 'Назад' });
    expect(button.getAttribute('type')).toBe('button');
    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('44 по умолчанию: иконка 24, штрих из токена; 42 — иконка 21, штрих 2', () => {
    render(
      <>
        <IconButton icon={Heart} aria-label="В избранное" />
        <IconButton icon={ArrowLeft} aria-label="Назад" size={42} />
      </>,
    );
    const big = screen.getByRole('button', { name: 'В избранное' });
    expect(big.dataset.size).toBe('44');
    expect(big.className).toContain('size-44');
    expect(big.querySelector('svg')?.getAttribute('width')).toBe('24');
    expect(big.querySelector('svg')?.getAttribute('stroke-width')).toBe('2.33');

    const small = screen.getByRole('button', { name: 'Назад' });
    expect(small.dataset.size).toBe('42');
    expect(small.className).toContain('size-42');
    expect(small.querySelector('svg')?.getAttribute('width')).toBe('21');
    expect(small.querySelector('svg')?.getAttribute('stroke-width')).toBe('2');
  });

  it('цвет иконки 42 — токен из icons.iconButton42.color, а не свой hex', () => {
    render(<IconButton icon={ArrowLeft} aria-label="Назад" size={42} />);
    const button = screen.getByRole('button', { name: 'Назад' });
    expect(button.className).toContain(`text-${icons.iconButton42.color}`);
    expect(button.className).not.toMatch(/text-\[#/);
  });

  it('disabled: кнопка недоступна, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(<IconButton icon={ArrowLeft} aria-label="Назад" disabled onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Назад' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('клик, ref как проп, className и атрибуты пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <IconButton
        icon={Heart}
        aria-label="В избранное"
        className="ml-10"
        onClick={onClick}
        ref={ref}
      />,
    );
    const button = screen.getByRole('button', { name: 'В избранное' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(button);
    expect(button.className).toContain('ml-10');
    // Без `pressed` кнопка — не переключатель.
    expect(button.hasAttribute('aria-pressed')).toBe(false);
  });

  it('pressed: переключатель с постоянной подписью, глиф залит favorite', () => {
    const { rerender } = render(
      <IconButton icon={Heart} aria-label="В избранное" pressed={false} />,
    );
    const button = screen.getByRole('button', { name: 'В избранное', pressed: false });
    expect(button.querySelector('svg')?.getAttribute('fill')).toBe('none');
    expect(button.className).toContain('aria-pressed:text-favorite');

    rerender(<IconButton icon={Heart} aria-label="В избранное" pressed />);
    expect(screen.getByRole('button', { name: 'В избранное', pressed: true })).toBe(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });

  it('aria-label обязателен на уровне типов', () => {
    // @ts-expect-error — без aria-label кнопка без текста недоступна скринридеру.
    const element = <IconButton icon={ArrowLeft} />;
    expect(element).toBeTruthy();
  });
});
