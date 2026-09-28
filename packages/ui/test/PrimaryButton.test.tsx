// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrimaryButton } from '../src/controls/PrimaryButton.tsx';

afterEach(cleanup);

describe('PrimaryButton', () => {
  it('cta по умолчанию: кнопка с доступным именем из текста, type="button", без иконки', () => {
    render(<PrimaryButton>Оформить подписку</PrimaryButton>);
    const button = screen.getByRole('button', { name: 'Оформить подписку' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.dataset.variant).toBe('cta');
    expect(button.className).toContain('recipe-cta');
    expect(button.className).toContain('h-47');
    expect(button.querySelector('svg')).toBeNull();
  });

  it('filter: «Фильтры» с иконкой sliders-horizontal 18, скрытой от скринридера', () => {
    render(<PrimaryButton variant="filter">Фильтры</PrimaryButton>);
    const button = screen.getByRole('button', { name: 'Фильтры' });
    expect(button.dataset.variant).toBe('filter');
    expect(button.className).toContain('recipe-button-primary');
    expect(button.className).toContain('rounded-button-primary');
    expect(button.className).toContain('h-48');
    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe(String(icons.filters.size));
  });

  it('pressable: нажатие через утилиту токенов', () => {
    render(<PrimaryButton>Оформить подписку</PrimaryButton>);
    expect(screen.getByRole('button').className).toContain('pressable');
  });

  it('disabled: кнопка недоступна, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(
      <PrimaryButton disabled onClick={onClick}>
        Оформить подписку
      </PrimaryButton>,
    );
    const button = screen.getByRole('button', { name: 'Оформить подписку' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('клик, ref как проп, className, type и атрибуты пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <PrimaryButton ref={ref} type="submit" className="w-full" data-testid="cta" onClick={onClick}>
        Оформить подписку
      </PrimaryButton>,
    );
    const button = screen.getByTestId('cta');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(button);
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.className).toContain('w-full');
  });
});
