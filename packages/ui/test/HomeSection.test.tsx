import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeSection } from '../src/cards/HomeSection.tsx';
import { HotCarousel } from '../src/cards/HotCarousel.tsx';

afterEach(cleanup);

describe('HomeSection', () => {
  it('заголовок — heading с кнопкой: имя — пилюля и заголовок; нажатие вызывает onOpenAll', () => {
    const onOpenAll = vi.fn();
    render(
      <HomeSection
        badge={{ icon: 'star', label: 'ТОП' }}
        title="товары недели"
        onOpenAll={onOpenAll}
      >
        <div>карточка</div>
      </HomeSection>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'ТОП товары недели' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ТОП товары недели' }));
    expect(onOpenAll).toHaveBeenCalledOnce();
    expect(screen.getByText('карточка')).toBeTruthy();
  });

  it('иконка пилюли и шеврон из токенов, скрыты от скринридера; пилюля — recipe-hot-badge-lg', () => {
    render(
      <HomeSection
        badge={{ icon: 'package', label: 'ТОП' }}
        title="поставщики недели"
        onOpenAll={() => {}}
      >
        {null}
      </HomeSection>,
    );
    const header = screen.getByRole('button', { name: 'ТОП поставщики недели' });
    const svgs = header.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    expect(svgs[0]?.getAttribute('width')).toBe(String(icons.homeSectionBadge.size));
    expect(svgs[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(svgs[1]?.getAttribute('width')).toBe(String(icons.homeSectionChevron.size));
    expect(header.querySelector('.recipe-hot-badge-lg')?.textContent).toBe('ТОП');
  });

  it('без onOpenAll — строка без кнопки и шеврона (FAQ); без иконки — только текст пилюли', () => {
    render(
      <HomeSection badge={{ label: 'FAQ' }} title="Ответы на вопросы">
        {null}
      </HomeSection>,
    );
    const heading = screen.getByRole('heading', { level: 2, name: 'FAQ Ответы на вопросы' });
    expect(heading.querySelector('button')).toBeNull();
    expect(heading.querySelector('svg')).toBeNull();
  });

  it('muted — заголовок и шеврон приглушены [9453]', () => {
    render(
      <HomeSection
        badge={{ icon: 'package', label: 'ТОП' }}
        title="поставщики недели"
        muted
        onOpenAll={() => {}}
      >
        {null}
      </HomeSection>,
    );
    const header = screen.getByRole('button', { name: 'ТОП поставщики недели' });
    expect(screen.getByText('поставщики недели').className).toContain('text-home-section-muted');
    expect(header.querySelectorAll('svg')[1]?.getAttribute('class')).toContain(
      'text-home-section-muted',
    );
  });

  it('ref как проп и className — на section', () => {
    const ref = createRef<HTMLElement>();
    render(
      <HomeSection
        badge={{ label: 'FAQ' }}
        title="Ответы"
        ref={ref}
        className="mx-6"
        data-testid="s"
      >
        {null}
      </HomeSection>,
    );
    const section = screen.getByTestId('s');
    expect(ref.current).toBe(section);
    expect(section.className).toContain('mx-6');
    expect(section.className).toContain('rounded-24');
  });
});

describe('HotCarousel', () => {
  it('ref и className — на прокручиваемом div; под ним — полоса прокрутки, скрытая от скринридера', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <HotCarousel ref={ref} className="mt-0" data-testid="carousel">
        {null}
      </HotCarousel>,
    );
    const carousel = screen.getByTestId('carousel');
    expect(ref.current).toBe(carousel);
    expect(carousel.className).toContain('overflow-x-auto');
    expect(carousel.className).toContain('mt-0');
    const track = carousel.nextElementSibling as HTMLElement;
    expect(track.getAttribute('aria-hidden')).toBe('true');
    expect(track.className).toContain('bg-scroll-track');
    expect(container.querySelector('.bg-scroll-thumb')).not.toBeNull();
  });

  it('гаснет только сторона со скрытым контентом; бегунок — доля видимого и прокрутки', () => {
    const onScroll = vi.fn();
    render(
      <HotCarousel data-testid="carousel" onScroll={onScroll}>
        <div>карточка</div>
      </HotCarousel>,
    );
    const el = screen.getByTestId('carousel');
    const track = el.nextElementSibling as HTMLElement;
    const thumb = track.firstElementChild as HTMLElement;
    // В happy-dom раскладки нет: без переполнения обе стороны не гаснут.
    expect(el.hasAttribute('data-overflow-start')).toBe(false);
    expect(el.hasAttribute('data-overflow-end')).toBe(false);

    // Лента 1345 в окне 348 (10 карточек, 9451), дорожка 330.
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 1345 });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 348 });
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 330 });
    const scrollTo = (x: number) => {
      el.scrollLeft = x;
      fireEvent.scroll(el);
    };
    scrollTo(0);
    expect(el.hasAttribute('data-overflow-start')).toBe(false);
    expect(el.hasAttribute('data-overflow-end')).toBe(true);
    const width = Number.parseFloat(thumb.style.width);
    expect(width).toBeCloseTo((330 * 348) / 1345, 5);
    expect(thumb.style.transform).toBe('translateX(0px)');

    scrollTo(150);
    expect(el.hasAttribute('data-overflow-start')).toBe(true);
    expect(el.hasAttribute('data-overflow-end')).toBe(true);
    const offset = Number.parseFloat(thumb.style.transform.replace('translateX(', ''));
    expect(offset).toBeCloseTo(((330 - width) * 150) / (1345 - 348), 5);

    scrollTo(997);
    expect(el.hasAttribute('data-overflow-end')).toBe(false);
    expect(Number.parseFloat(thumb.style.transform.replace('translateX(', ''))).toBeCloseTo(
      330 - width,
      5,
    );
    expect(onScroll).toHaveBeenCalledTimes(3);
  });
});
