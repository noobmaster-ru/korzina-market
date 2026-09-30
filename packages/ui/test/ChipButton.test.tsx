// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChipButton } from '../src/controls/ChipButton.tsx';

afterEach(cleanup);

describe('ChipButton', () => {
  it('переключатель мультивыбора: имя из текста, aria-pressed=false, на всю ячейку сетки', () => {
    render(<ChipButton pressed={false}>Новый Год</ChipButton>);
    const chip = screen.getByRole('button', { name: 'Новый Год', pressed: false });
    expect(chip.getAttribute('type')).toBe('button');
    expect(chip.className).toContain('w-full');
    expect(chip.className).toContain('min-h-58');
    expect(chip.className).toContain('rounded-choice-chip');
    // Фон, кайма, блик, тень и цвет текста — рецепт; текст — стиль по замеру.
    expect(chip.className).toContain('recipe-choice-chip');
    expect(chip.className).toContain('type-choice-chip');
    // Два ряда текста по 16 + поля 13 + кайма 1 = 60 (ревью 2.2: с py-14 было 62).
    expect(chip.className).toContain('py-13');
    expect(chip.className).toContain('pressable');
  });

  it('выбран [9445]: aria-pressed=true, синий рецепт — через вариант aria-pressed', () => {
    render(<ChipButton pressed>Женщинам</ChipButton>);
    const chip = screen.getByRole('button', { name: 'Женщинам', pressed: true });
    expect(chip.className).toContain('aria-pressed:recipe-choice-chip-selected');
  });

  it('клик переключает снаружи: компонент не хранит состояние', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ChipButton pressed={false} onClick={onClick}>
        Обувь
      </ChipButton>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Обувь' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Обувь' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    rerender(
      <ChipButton pressed onClick={onClick}>
        Обувь
      </ChipButton>,
    );
    expect(screen.getByRole('button', { name: 'Обувь' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('disabled: чип недоступен, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(
      <ChipButton pressed={false} disabled onClick={onClick}>
        Сумки
      </ChipButton>,
    );
    const chip = screen.getByRole('button', { name: 'Сумки' }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);
    fireEvent.click(chip);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ref как проп, className и атрибуты пробрасываются', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <ChipButton pressed={false} ref={ref} className="h-60" data-id="7">
        Мужчинам
      </ChipButton>,
    );
    const chip = screen.getByRole('button', { name: 'Мужчинам' });
    expect(ref.current).toBe(chip);
    expect(chip.className).toContain('h-60');
    expect(chip.dataset.id).toBe('7');
  });
});
