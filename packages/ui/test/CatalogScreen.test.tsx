import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CategoryTile, CategoryTileSkeleton } from '../src/cards/CategoryTile.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { CatalogScreen } from '../src/screens/catalog/CatalogScreen.tsx';

afterEach(cleanup);

const search = { placeholder: 'Поиск' };

describe('CatalogScreen', () => {
  it('плитки [9297]: поиск и сетка разделов, нажатие — наружу; ref — скролл-контейнер', () => {
    const onOpen = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <CatalogScreen
        ref={ref}
        search={search}
        content={{
          mode: 'tiles',
          tiles: [
            <CategoryTile key="a" onClick={onOpen}>
              Акции
            </CategoryTile>,
          ],
        }}
      />,
    );
    expect(screen.getByRole('searchbox', { name: 'Поиск' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Акции' }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('загрузка плиток — aria-busy у сетки', () => {
    const { container } = render(
      <CatalogScreen
        search={search}
        content={{ mode: 'tiles', tiles: [<CategoryTileSkeleton key="s" />], busy: true }}
      />,
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it('поиск на месте — выдача и подвал вместо плиток', () => {
    render(
      <CatalogScreen
        search={{ ...search, defaultValue: 'Штаны' }}
        content={{ mode: 'search', results: [<span key="r">Штаны</span>], footer: <i>Ещё</i> }}
      />,
    );
    expect(screen.getByRole('listitem').textContent).toBe('Штаны');
    expect(screen.getByText('Ещё')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('пустая выдача — текст вместо сетки', () => {
    render(
      <CatalogScreen
        search={search}
        content={{ mode: 'search', results: null, stateText: 'Ничего не нашлось.' }}
      />,
    );
    expect(screen.getByText('Ничего не нашлось.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
