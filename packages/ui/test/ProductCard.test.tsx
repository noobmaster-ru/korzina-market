// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCard, ProductCardSkeleton } from '../src/cards/ProductCard.tsx';

afterEach(cleanup);

const base = {
  photos: ['/a.webp', '/b.webp', '/c.webp'],
  name: 'Рубашка',
  price: '1 700 ₽',
  favorite: false,
  favoriteLabel: 'В избранное',
  href: '/product/1',
};

describe('ProductCard', () => {
  it('ссылка на товар: имя — цена и название без повторов, фото — декор без ориентиров', () => {
    const { container } = render(<ProductCard {...base} />);
    const link = screen.getByRole('link', { name: '1 700 ₽ Рубашка' });
    expect(link.getAttribute('href')).toBe('/product/1');
    // Фото карусели — декор ссылки: alt="" и без области-карусели и слайдов (APG — у галереи).
    expect(container.querySelectorAll('img')).toHaveLength(3);
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.queryByRole('region')).toBeNull();
    expect(container.querySelector('[aria-roledescription]')).toBeNull();
  });

  it('ссылка не перетаскивается — мышью листаются фото (web.telegram.org)', () => {
    render(<ProductCard {...base} />);
    expect(screen.getByRole('link').getAttribute('draggable')).toBe('false');
  });

  it('сердце — отдельная кнопка вне ссылки, переключатель с aria-pressed', () => {
    const onToggle = vi.fn();
    const onOpen = vi.fn();
    render(<ProductCard {...base} onToggleFavorite={onToggle} onOpen={onOpen} />);
    const heart = screen.getByRole('button', { name: 'В избранное', pressed: false });
    expect(heart.closest('a')).toBeNull();
    fireEvent.click(heart);
    expect(onToggle).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link'));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('в избранном: aria-pressed=true и data-favorite=on', () => {
    const { container } = render(<ProductCard {...base} favorite favoriteLabel="В избранное" />);
    expect(screen.getByRole('button', { name: 'В избранное', pressed: true })).toBeTruthy();
    expect((container.firstElementChild as HTMLElement).dataset.favorite).toBe('on');
  });

  it('«Акции»: бейджи Hot и скидки, старая цена зачёркнута, цена — price-fg', () => {
    const { container } = render(
      <ProductCard {...base} hot="Hot" discount={33} oldPrice="1 500 ₽" price="999 ₽" />,
    );
    expect(screen.getByText('Hot')).toBeTruthy();
    expect(screen.getByText('-33%')).toBeTruthy();
    const old = screen.getByText('1 500 ₽');
    expect(old.tagName).toBe('S');
    expect(old.closest('p')?.className).toContain('text-price-fg');
    // Без старой цены — text-primary (9300, 9321).
    cleanup();
    render(<ProductCard {...base} />);
    expect(screen.getByText('1 700 ₽').className).toContain('text-text-primary');
    expect(container).toBeTruthy();
  });

  it('точки: по числу фото, вид sm по умолчанию и xs для «Акций»', () => {
    const { container, rerender } = render(<ProductCard {...base} />);
    const pill = () => container.querySelector('[data-size]') as HTMLElement;
    expect(pill().dataset.size).toBe('sm');
    expect(pill().querySelectorAll('[data-state]')).toHaveLength(3);
    rerender(<ProductCard {...base} dots="xs" />);
    expect(pill().dataset.size).toBe('xs');
  });

  it('название до 2 строк: line-clamp-2 и место под 2 строки', () => {
    render(<ProductCard {...base} name="Мужской спортивный костюм" />);
    const name = screen.getByText('Мужской спортивный костюм');
    expect(name.className).toContain('line-clamp-2');
    expect(name.className).toContain('h-34');
  });

  it('без фото — заглушка вместо карусели, декор (имя ссылки — цена и название)', () => {
    const { container } = render(<ProductCard {...base} photos={[]} />);
    const placeholder = container.querySelector('[data-variant="placeholder"]') as HTMLElement;
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.getByRole('link', { name: '1 700 ₽ Рубашка' })).toBeTruthy();
  });

  it('ref и className — на корень article', () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(<ProductCard {...base} ref={ref} className="w-180" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.tagName).toBe('ARTICLE');
    expect(ref.current).toBe(root);
    expect(root.className).toContain('w-180');
  });

  it('скелетон скрыт от скринридера и повторяет боксы карточки', () => {
    const { container } = render(<ProductCardSkeleton className="w-180" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelectorAll('[data-variant="loading"]')).toHaveLength(4);
  });
});
