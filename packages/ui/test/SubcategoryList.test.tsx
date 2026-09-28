// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SubcategoryList,
  SubcategoryRow,
  SubcategoryRowSkeleton,
} from '../src/cards/SubcategoryList.tsx';

afterEach(cleanup);

describe('SubcategoryList / SubcategoryRow', () => {
  it('список строк-кнопок; «Все товары» — иконбокс с package 32 и акцентным весом', () => {
    render(
      <SubcategoryList>
        <SubcategoryRow variant="all">Все товары</SubcategoryRow>
        <SubcategoryRow image={<img src="/b.png" alt="" />}>Блузки и рубашки</SubcategoryRow>
        <SubcategoryRow>Большие размеры</SubcategoryRow>
      </SubcategoryList>,
    );
    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);

    const all = screen.getByRole('button', { name: 'Все товары' });
    expect(all.dataset.variant).toBe('all');
    const svg = all.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe(String(icons.allProducts.size));
    // Акцент — `type-list-lg-accent` (800 §12.3); компенсация рендера — только на стенде.
    expect(screen.getByText('Все товары').className).toContain('type-list-lg-accent');
    expect(screen.getByText('Блузки и рубашки').className).not.toContain('type-list-lg-accent');
  });

  it('миниатюра: картинка скрыта от скринридера; без картинки — placeholder', () => {
    render(
      <SubcategoryList>
        <SubcategoryRow image={<img src="/b.png" alt="" />}>Блузки и рубашки</SubcategoryRow>
        <SubcategoryRow>Большие размеры</SubcategoryRow>
      </SubcategoryList>,
    );
    const withImage = screen.getByRole('button', { name: 'Блузки и рубашки' });
    expect(withImage.querySelector('img')?.parentElement?.getAttribute('aria-hidden')).toBe('true');
    const empty = screen.getByRole('button', { name: 'Большие размеры' });
    expect(empty.querySelector('img')).toBeNull();
    expect(empty.querySelector('.bg-placeholder')).toBeTruthy();
  });

  it('клик по строке, ref и className: у строки — на кнопке, у списка — на ul', () => {
    const onClick = vi.fn();
    const rowRef = createRef<HTMLButtonElement>();
    const listRef = createRef<HTMLUListElement>();
    render(
      <SubcategoryList ref={listRef} className="mx-14">
        <SubcategoryRow ref={rowRef} className="py-0" onClick={onClick}>
          Платья
        </SubcategoryRow>
      </SubcategoryList>,
    );
    const row = screen.getByRole('button', { name: 'Платья' });
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledOnce();
    expect(rowRef.current).toBe(row);
    expect(row.className).toContain('py-0');
    expect(listRef.current).toBe(screen.getByRole('list'));
    expect(screen.getByRole('list').className).toContain('mx-14');
    expect(screen.getByRole('list').className).toContain('rounded-32');
  });

  it('скелетон строки — элемент списка со скелетонами миниатюры и подписи', () => {
    render(
      <SubcategoryList aria-busy>
        <SubcategoryRowSkeleton />
      </SubcategoryList>,
    );
    const item = screen.getByRole('listitem');
    expect(item.querySelectorAll('.skeleton')).toHaveLength(2);
  });
});
