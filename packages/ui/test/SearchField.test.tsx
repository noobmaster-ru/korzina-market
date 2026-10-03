import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchField } from '../src/controls/SearchField.tsx';

afterEach(cleanup);

describe('SearchField', () => {
  it('очистка доступна одним нажатием и возвращает фокус полю', () => {
    function Controlled() {
      const [value, setValue] = useState('https://www.wildberries.ru/basket?shareId=long-fixture');
      return (
        <SearchField
          placeholder="Ссылка"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onClear={value ? () => setValue('') : undefined}
          clearLabel="Очистить поиск"
        />
      );
    }
    render(<Controlled />);
    fireEvent.click(screen.getByRole('button', { name: 'Очистить поиск' }));
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('button', { name: 'Очистить поиск' })).toBeNull();
  });
  it('поле type="search" с доступным именем из плейсхолдера; лупа скрыта от скринридера', () => {
    render(<SearchField placeholder="Поиск" />);
    const input = screen.getByRole('searchbox', { name: 'Поиск' });
    expect(input.getAttribute('type')).toBe('search');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
    expect(input.getAttribute('placeholder')).toBe('Поиск');
    const svg = input.parentElement?.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('aria-label важнее плейсхолдера', () => {
    render(<SearchField placeholder="Найти в избранном" aria-label="Поиск по избранному" />);
    expect(screen.getByRole('searchbox', { name: 'Поиск по избранному' })).toBeTruthy();
  });

  it('варианты: default — 52,33 с фаской и штрих лупы 2; hero — 60 без фаски и штрих 2,33', () => {
    render(
      <>
        <SearchField placeholder="Обычный" />
        <SearchField placeholder="Hero" variant="hero" />
      </>,
    );
    const field = screen.getByRole('searchbox', { name: 'Обычный' }).parentElement as HTMLElement;
    expect(field.dataset.variant).toBe('default');
    expect(field.className).toContain('h-[52.33px]');
    expect(field.className).toContain('bevel');
    expect(field.querySelector('svg')?.getAttribute('stroke-width')).toBe('2');

    const hero = screen.getByRole('searchbox', { name: 'Hero' }).parentElement as HTMLElement;
    expect(hero.dataset.variant).toBe('hero');
    expect(hero.className).toContain('h-60');
    expect(hero.className).not.toContain('bevel');
    expect(hero.querySelector('svg')?.getAttribute('stroke-width')).toBe('2.33');
  });

  it('неконтролируемый: defaultValue и ввод', () => {
    render(<SearchField placeholder="Поиск" defaultValue="Штаны" />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input.value).toBe('Штаны');
    fireEvent.change(input, { target: { value: 'Шорты' } });
    expect(input.value).toBe('Шорты');
  });

  it('контролируемый: value и onChange', () => {
    const onChange = vi.fn();
    function Controlled() {
      const [value, setValue] = useState('');
      return (
        <SearchField
          placeholder="Поиск"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setValue(event.target.value.toUpperCase());
          }}
        />
      );
    }
    render(<Controlled />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'рубашка' } });
    expect(onChange).toHaveBeenCalledWith('рубашка');
    expect(input.value).toBe('РУБАШКА');
  });

  it('className — на корень, ref и остальные атрибуты — на input; disabled', () => {
    const ref = createRef<HTMLInputElement>();
    render(<SearchField placeholder="Поиск" className="mx-12" ref={ref} name="q" disabled />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(ref.current).toBe(input);
    expect(input.name).toBe('q');
    expect(input.disabled).toBe(true);
    expect(input.parentElement?.className).toContain('mx-12');
    expect(input.className).not.toContain('mx-12');
  });

  it('кнопки очистки нет (её нет на скриншотах)', () => {
    render(<SearchField placeholder="Поиск" defaultValue="Штаны" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
