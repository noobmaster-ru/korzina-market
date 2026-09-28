// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecondaryButton } from '../src/controls/SecondaryButton.tsx';

afterEach(cleanup);

describe('SecondaryButton', () => {
  it('кнопка-пилюля с доступным именем из текста, цвета btn-neutral', () => {
    render(<SecondaryButton>Отменить подписку</SecondaryButton>);
    const button = screen.getByRole('button', { name: 'Отменить подписку' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('rounded-pill');
    expect(button.className).toContain('h-44');
    expect(button.className).toContain('bg-btn-neutral-bg');
    expect(button.className).toContain('text-btn-neutral-fg');
    expect(button.className).toContain('pressable');
  });

  it('disabled: кнопка недоступна, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(
      <SecondaryButton disabled onClick={onClick}>
        Отменить подписку
      </SecondaryButton>,
    );
    const button = screen.getByRole('button', { name: 'Отменить подписку' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('клик, ref как проп, className и атрибуты пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <SecondaryButton ref={ref} className="mx-auto" aria-describedby="note" onClick={onClick}>
        Отменить подписку
      </SecondaryButton>,
    );
    const button = screen.getByRole('button', { name: 'Отменить подписку' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(button);
    expect(button.className).toContain('mx-auto');
    expect(button.getAttribute('aria-describedby')).toBe('note');
  });
});
