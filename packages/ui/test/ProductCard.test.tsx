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

  it('карусель — нативная прокрутка со snap: не в порядке Tab, точки — по позиции', () => {
    const { container } = render(<ProductCard {...base} />);
    const viewport = container.querySelector('.snap-x') as HTMLElement;
    expect(viewport.tabIndex).toBe(-1);
    expect(viewport.className).toContain('snap-mandatory');
    // Раскладки в happy-dom нет: ширина слайда и прокрутка — вручную.
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 180 });
    viewport.scrollLeft = 360;
    fireEvent.scroll(viewport);
    const dots = container.querySelectorAll('[data-size] [data-state]');
    expect([...dots].map((dot) => (dot as HTMLElement).dataset.state)).toEqual([
      'off',
      'off',
      'on',
    ]);
  });

  it('мышь листает фото перетаскиванием, клик после него не открывает товар', () => {
    const onOpen = vi.fn();
    const { container } = render(<ProductCard {...base} onOpen={onOpen} />);
    const viewport = container.querySelector('.snap-x') as HTMLElement;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 180 });
    viewport.setPointerCapture = vi.fn();
    viewport.scrollTo = vi.fn();
    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1 };
    fireEvent.pointerDown(viewport, { ...pointer, clientX: 150 });
    fireEvent.pointerMove(viewport, { ...pointer, clientX: 90 });
    expect(viewport.scrollLeft).toBe(60);
    expect(viewport.dataset.dragging).toBe('');
    fireEvent.pointerUp(viewport, { ...pointer, clientX: 90 });
    // Сдвиг 60 из 180 — больше пятой части: доводка на следующее фото.
    expect(viewport.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 180 }));
    fireEvent.click(viewport);
    expect(onOpen).not.toHaveBeenCalled();
    // Нажатие без сдвига — обычный переход.
    fireEvent.pointerDown(viewport, { ...pointer, clientX: 100 });
    fireEvent.pointerUp(viewport, { ...pointer, clientX: 101 });
    fireEvent.click(viewport);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('перетаскивание отменено (pointercancel, без координат) — к ближайшему фото', () => {
    const { container } = render(<ProductCard {...base} />);
    const viewport = container.querySelector('.snap-x') as HTMLElement;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 180 });
    viewport.setPointerCapture = vi.fn();
    viewport.scrollTo = vi.fn();
    const pointer = { pointerId: 3, pointerType: 'mouse', button: 0, buttons: 1 };
    fireEvent.pointerDown(viewport, { ...pointer, clientX: 150 });
    fireEvent.pointerMove(viewport, { ...pointer, clientX: 110 });
    fireEvent.pointerCancel(viewport, { ...pointer, clientX: 0 });
    // Сдвиг 40 из 180 — ближе к первому фото.
    expect(viewport.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 0 }));
  });

  it('кнопку отпустили вне фото до перетаскивания — наведение мыши фото не листает', () => {
    const { container } = render(<ProductCard {...base} />);
    const viewport = container.querySelector('.snap-x') as HTMLElement;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 180 });
    viewport.setPointerCapture = vi.fn();
    const mouse = { pointerId: 4, pointerType: 'mouse', button: 0 };
    fireEvent.pointerDown(viewport, { ...mouse, buttons: 1, clientX: 150 });
    // pointerup ушёл мимо фото; дальше мышь просто водят над ним.
    fireEvent.pointerMove(viewport, { ...mouse, buttons: 0, clientX: 60 });
    fireEvent.pointerMove(viewport, { ...mouse, buttons: 0, clientX: 20 });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.dataset.dragging).toBeUndefined();
  });

  it('новое перетаскивание отменяет доводку прошлого: snap не включится посреди него', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<ProductCard {...base} />);
      const viewport = container.querySelector('.snap-x') as HTMLElement;
      Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 180 });
      viewport.setPointerCapture = vi.fn();
      viewport.scrollTo = vi.fn();
      const pointer = { pointerId: 5, pointerType: 'mouse', button: 0, buttons: 1 };
      fireEvent.pointerDown(viewport, { ...pointer, clientX: 150 });
      fireEvent.pointerMove(viewport, { ...pointer, clientX: 100 });
      fireEvent.pointerUp(viewport, { ...pointer, clientX: 100 });
      fireEvent.click(viewport);
      // Второе перетаскивание начинается до конца доводки первого.
      vi.advanceTimersByTime(200);
      fireEvent.pointerDown(viewport, { ...pointer, clientX: 150 });
      fireEvent.pointerMove(viewport, { ...pointer, clientX: 100 });
      vi.advanceTimersByTime(400);
      expect(viewport.dataset.dragging).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('палец листает нативно: касание не перетаскивание, тап открывает товар', () => {
    const onOpen = vi.fn();
    const { container } = render(<ProductCard {...base} onOpen={onOpen} />);
    const viewport = container.querySelector('.snap-x') as HTMLElement;
    const touch = { pointerId: 2, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(viewport, { ...touch, clientX: 150 });
    fireEvent.pointerMove(viewport, { ...touch, clientX: 60 });
    expect(viewport.scrollLeft).toBe(0);
    fireEvent.click(viewport);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('priority — первое фото сразу и с высоким приоритетом, остальные лениво (§5.3)', () => {
    const { container, rerender } = render(<ProductCard {...base} />);
    const loading = () =>
      [...container.querySelectorAll('img')].map((img) => img.getAttribute('loading'));
    expect(loading()).toEqual(['lazy', 'lazy', 'lazy']);
    rerender(<ProductCard {...base} priority />);
    expect(loading()).toEqual(['eager', 'lazy', 'lazy']);
    expect(container.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
  });

  it('фото с источниками — <picture>: AVIF, затем WebP (§5.3)', () => {
    const { container } = render(
      <ProductCard
        {...base}
        photos={[
          {
            src: '/p@2x.webp',
            srcSet: '/p@2x.webp 2x, /p@3x.webp 3x',
            sources: [
              { type: 'image/avif', srcSet: '/p@2x.avif 2x, /p@3x.avif 3x' },
              { type: 'image/webp', srcSet: '/p@2x.webp 2x, /p@3x.webp 3x' },
            ],
          },
        ]}
      />,
    );
    const types = [...container.querySelectorAll('picture source')].map((source) =>
      source.getAttribute('type'),
    );
    expect(types).toEqual(['image/avif', 'image/webp']);
    expect(container.querySelector('picture img')?.getAttribute('src')).toBe('/p@2x.webp');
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
