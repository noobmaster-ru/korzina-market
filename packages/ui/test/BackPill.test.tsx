// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackPill } from '../src/navigation/BackPill.tsx';

afterEach(cleanup);

describe('BackPill', () => {
  it('кнопка «Назад»: имя из текста, стрелка скрыта от скринридера', () => {
    render(<BackPill>Назад</BackPill>);
    const button = screen.getByRole('button', { name: 'Назад' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('h-38');
    expect(button.className).toContain('rounded-pill');
    expect(button.className).toContain('bevel');
    expect(button.className).toContain('pressable');
    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe('24');
  });

  it('disabled: кнопка недоступна, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(
      <BackPill disabled onClick={onClick}>
        Назад
      </BackPill>,
    );
    const button = screen.getByRole('button', { name: 'Назад' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('клик, ref как проп, className и атрибуты пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <BackPill ref={ref} className="absolute" data-testid="back" onClick={onClick}>
        Назад
      </BackPill>,
    );
    const button = screen.getByTestId('back');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(button);
    expect(button.className).toContain('absolute');
  });
});
