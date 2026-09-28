// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CategoryGrid, CategoryTile, CategoryTileSkeleton } from '../src/cards/CategoryTile.tsx';

afterEach(cleanup);

describe('CategoryTile', () => {
  it('кнопка с именем из подписи; картинка скрыта от скринридера', () => {
    render(<CategoryTile image={<img src="/t.png" alt="" />}>Поставщики</CategoryTile>);
    const tile = screen.getByRole('button', { name: 'Поставщики' });
    expect(tile.getAttribute('type')).toBe('button');
    expect(tile.dataset.image).toBe('on');
    const img = tile.querySelector('img');
    expect(img?.parentElement?.getAttribute('aria-hidden')).toBe('true');
  });

  it('без картинки — заливка placeholder; плитка 5:6, r16, подпись ≤ 2 строк', () => {
    render(<CategoryTile>Новый Год</CategoryTile>);
    const tile = screen.getByRole('button', { name: 'Новый Год' });
    expect(tile.dataset.image).toBe('off');
    expect(tile.querySelector('img')).toBeNull();
    expect(tile.className).toContain('bg-placeholder');
    expect(tile.className).toContain('aspect-[5/6]');
    expect(tile.className).toContain('rounded-16');
    expect(screen.getByText('Новый Год').className).toContain('line-clamp-2');
    expect(screen.getByText('Новый Год').className).toContain('text-text-tile');
  });

  it('клик, ref как проп, className пробрасываются', () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <CategoryTile ref={ref} className="col-span-1" onClick={onClick}>
        Акции
      </CategoryTile>,
    );
    const tile = screen.getByRole('button', { name: 'Акции' });
    fireEvent.click(tile);
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(tile);
    expect(tile.className).toContain('col-span-1');
  });
});

describe('CategoryGrid', () => {
  it('3 колонки через 7, ряды через 8; поля по варианту: главная 10, каталог 18', () => {
    render(
      <>
        <CategoryGrid variant="home" data-testid="home">
          <CategoryTile>Поставщики</CategoryTile>
        </CategoryGrid>
        <CategoryGrid variant="catalog" data-testid="catalog">
          <CategoryTile>Поставщики</CategoryTile>
        </CategoryGrid>
      </>,
    );
    const home = screen.getByTestId('home');
    expect(home.dataset.variant).toBe('home');
    expect(home.className).toContain('grid-cols-3');
    expect(home.className).toContain('gap-x-7');
    expect(home.className).toContain('gap-y-8');
    expect(home.className).toContain('px-10');
    expect(screen.getByTestId('catalog').className).toContain('px-18');
  });

  it('скелетон плитки — декор с шиммером', () => {
    render(<CategoryTileSkeleton data-testid="sk" />);
    const sk = screen.getByTestId('sk');
    expect(sk.getAttribute('aria-hidden')).toBe('true');
    expect(sk.className).toContain('skeleton');
    expect(sk.className).toContain('aspect-[5/6]');
  });
});
