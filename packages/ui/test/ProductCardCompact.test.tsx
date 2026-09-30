// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProductCardCompact,
  ProductCardCompactSkeleton,
} from '../src/cards/ProductCardCompact.tsx';

afterEach(cleanup);

const base = {
  price: '600 ₽',
  name: 'Укороченное пальто',
  favorite: false,
  favoriteLabel: 'В избранное',
  href: '/product/42',
};

describe('ProductCardCompact', () => {
  it('статья: ссылка на товар с фото, ценой и названием, без бейджа Hot [9451]; ♡ glass вне ссылки', () => {
    const onOpen = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(<ProductCardCompact {...base} image={<img src="/p.webp" alt="" />} onOpen={onOpen} />);
    const link = screen.getByRole('link', { name: /600 ₽.*Укороченное пальто/ });
    expect(link.getAttribute('href')).toBe('/product/42');
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledOnce();
    // Фото — внутри ссылки: нажимается и обводится фокусом вместе с ценой.
    expect(link.querySelector('img')?.parentElement?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText('Hot')).toBeNull();
    // Название — `product-name-sm`, до 2 строк.
    expect(screen.getByText('Укороченное пальто').className).toContain('type-product-name-sm');
    const fav = screen.getByRole('button', { name: 'В избранное' });
    expect(link.contains(fav)).toBe(false);
    expect(fav.dataset.variant).toBe('glass');
    expect(fav.getAttribute('aria-pressed')).toBe('false');
  });

  it('pressed (§12.7): вся ссылка — `pressable`', () => {
    render(<ProductCardCompact {...base} image={<img src="/p.webp" alt="" />} />);
    expect(screen.getByRole('link').className).toContain('pressable');
  });

  it('♡: onToggleFavorite, состояние — aria-pressed и data-favorite на корне', () => {
    const onToggleFavorite = vi.fn();
    const { rerender } = render(
      <ProductCardCompact {...base} onToggleFavorite={onToggleFavorite} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'В избранное' }));
    expect(onToggleFavorite).toHaveBeenCalledOnce();
    expect(screen.getByRole('article').dataset.favorite).toBe('off');
    rerender(<ProductCardCompact {...base} favorite onToggleFavorite={onToggleFavorite} />);
    expect(screen.getByRole('button', { name: 'В избранное' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('article').dataset.favorite).toBe('on');
  });

  it('без hot — бейджа нет; без фото — заглушка placeholder', () => {
    render(<ProductCardCompact {...base} />);
    expect(screen.queryByText('Hot')).toBeNull();
    const article = screen.getByRole('article');
    expect(article.querySelector('img')).toBeNull();
    expect(article.querySelector('.bg-placeholder')).toBeTruthy();
  });

  it('ширина 124, ref как проп и className — на article', () => {
    const ref = createRef<HTMLElement>();
    render(<ProductCardCompact {...base} ref={ref} className="snap-start" />);
    const article = screen.getByRole('article');
    expect(ref.current).toBe(article);
    expect(article.className).toContain('w-124');
    expect(article.className).toContain('snap-start');
  });

  it('название — место под 2 строки всегда: высота карточки не зависит от текста', () => {
    render(<ProductCardCompact {...base} />);
    expect(screen.getByText(base.name as string).className).toContain('h-28');
  });

  it('скелетон: фото, цена и две строки названия — в боксах карточки', () => {
    render(<ProductCardCompactSkeleton data-testid="sk" />);
    const skeleton = screen.getByTestId('sk');
    expect(skeleton.querySelectorAll('.skeleton')).toHaveLength(4);
    // Строка цены — тот же текст с обрезкой по cap, что у карточки; место названия — 2 строки.
    expect(skeleton.querySelector('.type-price-sm.trim-cap')).toBeTruthy();
    expect(skeleton.querySelector('.h-28')).toBeTruthy();
  });
});
