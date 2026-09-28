// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HotCarousel, HotOffersCard } from '../src/cards/HotOffersCard.tsx';

afterEach(cleanup);

describe('HotOffersCard', () => {
  it('заголовок — heading с кнопкой; нажатие вызывает onOpenAll', () => {
    const onOpenAll = vi.fn();
    render(
      <HotOffersCard title="Горячие предложения" onOpenAll={onOpenAll}>
        <HotCarousel>
          <div>карточка</div>
        </HotCarousel>
      </HotOffersCard>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Горячие предложения' })).toBeTruthy();
    const header = screen.getByRole('button', { name: 'Горячие предложения' });
    fireEvent.click(header);
    expect(onOpenAll).toHaveBeenCalledOnce();
    expect(screen.getByText('карточка')).toBeTruthy();
  });

  it('пламя 18 и шеврон 24 из токенов, скрыты от скринридера; пилюля — recipe-hot-badge-lg', () => {
    render(
      <HotOffersCard title="Горячие предложения">
        <HotCarousel>{null}</HotCarousel>
      </HotOffersCard>,
    );
    const header = screen.getByRole('button', { name: 'Горячие предложения' });
    const svgs = header.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    expect(svgs[0]?.getAttribute('width')).toBe(String(icons.hotOffersFlame.size));
    expect(svgs[1]?.getAttribute('width')).toBe(String(icons.hotOffersChevron.size));
    expect(header.querySelector('.recipe-hot-badge-lg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('ref как проп и className: у карточки — на section, у карусели — на прокручиваемом div', () => {
    const cardRef = createRef<HTMLElement>();
    const carouselRef = createRef<HTMLDivElement>();
    render(
      <HotOffersCard title="Горячие предложения" ref={cardRef} className="mx-6" data-testid="card">
        <HotCarousel ref={carouselRef} className="mt-0" data-testid="carousel">
          {null}
        </HotCarousel>
      </HotOffersCard>,
    );
    const card = screen.getByTestId('card');
    expect(cardRef.current).toBe(card);
    expect(card.className).toContain('mx-6');
    expect(card.className).toContain('rounded-24');
    const carousel = screen.getByTestId('carousel');
    expect(carouselRef.current).toBe(carousel);
    expect(carousel.className).toContain('overflow-x-auto');
    expect(carousel.className).toContain('mt-0');
  });

  it('карусель: гаснет только сторона со скрытым контентом (data-overflow-start/end)', () => {
    const onScroll = vi.fn();
    render(
      <HotCarousel data-testid="carousel" onScroll={onScroll}>
        <div>карточка</div>
      </HotCarousel>,
    );
    const el = screen.getByTestId('carousel');
    // В happy-dom раскладки нет: без переполнения обе стороны не гаснут.
    expect(el.hasAttribute('data-overflow-start')).toBe(false);
    expect(el.hasAttribute('data-overflow-end')).toBe(false);

    // Контент 500 в окне 348 (как 4 карточки в карусели 9326).
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 500 });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 348 });
    const scrollTo = (x: number) => {
      el.scrollLeft = x;
      fireEvent.scroll(el);
    };
    scrollTo(0);
    expect(el.hasAttribute('data-overflow-start')).toBe(false);
    expect(el.hasAttribute('data-overflow-end')).toBe(true);
    scrollTo(115);
    expect(el.hasAttribute('data-overflow-start')).toBe(true);
    expect(el.hasAttribute('data-overflow-end')).toBe(true);
    scrollTo(152);
    expect(el.hasAttribute('data-overflow-start')).toBe(true);
    expect(el.hasAttribute('data-overflow-end')).toBe(false);
    expect(onScroll).toHaveBeenCalledTimes(3);
  });
});
