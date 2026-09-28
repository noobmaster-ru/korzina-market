// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FavoriteButton } from '../src/controls/FavoriteButton.tsx';

afterEach(cleanup);

describe('FavoriteButton', () => {
  it('переключатель: имя из aria-label, aria-pressed=false, сердце не залито и скрыто', () => {
    render(<FavoriteButton aria-label="В избранное" pressed={false} />);
    const button = screen.getByRole('button', { name: 'В избранное', pressed: false });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.className).toContain('text-heart-icon');
    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('fill')).toBe('none');
  });

  it('в избранном: aria-pressed=true, рецепт favorite-btn-active, сердце залито currentColor', () => {
    // Подпись постоянная — состояние только в aria-pressed (APG, toggle button).
    render(<FavoriteButton aria-label="В избранное" pressed />);
    const button = screen.getByRole('button', { name: 'В избранное', pressed: true });
    expect(button.className).toContain('recipe-favorite-btn-active');
    expect(button.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });

  it('варианты: list Ø42 по умолчанию, photo Ø35,67, glass Ø30', () => {
    render(
      <>
        <FavoriteButton aria-label="list" pressed={false} />
        <FavoriteButton aria-label="photo" pressed={false} variant="photo" />
        <FavoriteButton aria-label="glass" pressed={false} variant="glass" />
      </>,
    );
    const list = screen.getByRole('button', { name: 'list' });
    expect(list.dataset.variant).toBe('list');
    expect(list.className).toContain('size-42');
    expect(list.querySelector('svg')?.getAttribute('width')).toBe('21');

    const photo = screen.getByRole('button', { name: 'photo' });
    expect(photo.dataset.variant).toBe('photo');
    expect(photo.className).toContain('size-[35.67px]');

    const glass = screen.getByRole('button', { name: 'glass' });
    expect(glass.dataset.variant).toBe('glass');
    expect(glass.className).toContain('size-30');
    expect(glass.querySelector('svg')?.getAttribute('width')).toBe('17');
  });

  it('disabled: кнопка недоступна, клик не доходит до обработчика', () => {
    const onClick = vi.fn();
    render(<FavoriteButton aria-label="В избранное" pressed={false} disabled onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'В избранное' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('клик, ref как проп, className и атрибуты пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <FavoriteButton
        aria-label="В избранное"
        pressed={false}
        ref={ref}
        className="absolute top-9 right-9"
        onClick={onClick}
      />,
    );
    const button = screen.getByRole('button', { name: 'В избранное' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(button);
    expect(button.className).toContain('absolute top-9 right-9');
  });

  it('aria-label и pressed обязательны на уровне типов', () => {
    // @ts-expect-error — без aria-label кнопка без текста недоступна скринридеру.
    const noLabel = <FavoriteButton pressed={false} />;
    // @ts-expect-error — состояние переключателя задаётся явно.
    const noPressed = <FavoriteButton aria-label="В избранное" />;
    expect(noLabel && noPressed).toBeTruthy();
  });
});
