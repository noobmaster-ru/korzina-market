import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppHeader, HeroFavButton } from '../src/navigation/AppHeader.tsx';

afterEach(cleanup);

describe('AppHeader', () => {
  it('header: кнопка избранного со счётчиком, hero-поиск, заглушка логотипа «Корзина»', () => {
    const onFavoritesClick = vi.fn();
    render(
      <AppHeader
        favoritesCount={3}
        favoritesLabel="Избранное"
        onFavoritesClick={onFavoritesClick}
        search={{ placeholder: 'Поиск' }}
      />,
    );
    expect(screen.getByRole('banner')).toBeTruthy();
    // Счётчик — описание кнопки: «Избранное, кнопка, 3».
    const fav = screen.getByRole('button', { name: 'Избранное', description: '3' });
    expect(fav.querySelector('[data-variant="hero"]')?.textContent).toBe('3');
    fireEvent.click(fav);
    expect(onFavoritesClick).toHaveBeenCalledOnce();
    const search = screen.getByRole('searchbox', { name: 'Поиск' });
    expect(search.parentElement?.dataset.variant).toBe('hero');
    expect(screen.getByText('Корзина')).toBeTruthy();
  });

  it('слоты логотипа и декора', () => {
    render(
      <AppHeader
        favoritesCount={0}
        favoritesLabel="Избранное"
        search={{ placeholder: 'Поиск' }}
        logo={<img alt="Логотип" src="data:," />}
        decor={<svg data-testid="decor" />}
      />,
    );
    expect(screen.getByAltText('Логотип')).toBeTruthy();
    expect(screen.queryByText('Корзина')).toBeNull();
    expect(screen.getByTestId('decor')).toBeTruthy();
  });

  it('пропсы поиска доходят до input: value/onChange', () => {
    const onChange = vi.fn();
    render(
      <AppHeader
        favoritesCount={0}
        favoritesLabel="Избранное"
        search={{ placeholder: 'Поиск', value: 'Штаны', onChange }}
      />,
    );
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input.value).toBe('Штаны');
    fireEvent.change(input, { target: { value: 'Шорты' } });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('сворачивание: --collapse и data-state по прокрутке скролл-контейнера (51,33 — полностью)', () => {
    render(
      <div data-testid="scroller" style={{ overflowY: 'auto', height: 300 }}>
        <AppHeader
          favoritesCount={0}
          favoritesLabel="Избранное"
          search={{ placeholder: 'Поиск' }}
        />
        <div style={{ height: 2000 }} />
      </div>,
    );
    const scroller = screen.getByTestId('scroller');
    const header = screen.getByRole('banner');
    expect(header.dataset.state).toBe('expanded');
    expect(header.style.getPropertyValue('--collapse')).toBe('0');

    act(() => {
      scroller.scrollTop = 25;
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(Number(header.style.getPropertyValue('--collapse'))).toBeCloseTo(25 / 51.33, 3);
    expect(header.dataset.state).toBe('expanded');

    act(() => {
      scroller.scrollTop = 300;
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(header.style.getPropertyValue('--collapse')).toBe('1');
    expect(header.dataset.state).toBe('collapsed');
  });

  it('className, ref и атрибуты — на корень', () => {
    const ref = createRef<HTMLElement>();
    render(
      <AppHeader
        favoritesCount={0}
        favoritesLabel="Избранное"
        search={{ placeholder: 'Поиск' }}
        className="mb-10"
        ref={ref}
        id="hero"
      />,
    );
    const header = screen.getByRole('banner');
    expect(ref.current).toBe(header);
    expect(header.className).toContain('mb-10');
    expect(header.className).toContain('sticky');
    expect(header.id).toBe('hero');
  });

  it('внешний ref (объект или функция) не ломает сворачивание', () => {
    const objectRef = createRef<HTMLElement>();
    const callbackRef = vi.fn();
    const { unmount } = render(
      <div data-testid="scroller" style={{ overflowY: 'auto', height: 300 }}>
        <AppHeader
          favoritesCount={0}
          favoritesLabel="Избранное"
          search={{ placeholder: 'Поиск' }}
          ref={objectRef}
        />
        <AppHeader
          favoritesCount={0}
          favoritesLabel="Избранное"
          search={{ placeholder: 'Поиск' }}
          ref={callbackRef}
        />
        <div style={{ height: 2000 }} />
      </div>,
    );
    const [first, second] = screen.getAllByRole('banner') as HTMLElement[];
    expect(objectRef.current).toBe(first);
    expect(callbackRef).toHaveBeenLastCalledWith(second);
    act(() => {
      const scroller = screen.getByTestId('scroller');
      scroller.scrollTop = 300;
      scroller.dispatchEvent(new Event('scroll'));
    });
    for (const header of [first, second]) {
      expect(header?.style.getPropertyValue('--collapse')).toBe('1');
      expect(header?.dataset.state).toBe('collapsed');
    }
    unmount();
    expect(objectRef.current).toBeNull();
    expect(callbackRef).toHaveBeenLastCalledWith(null);
  });
});

describe('HeroFavButton', () => {
  it('сердце скрыто от скринридера, счётчик — Badge hero и описание кнопки; disabled', () => {
    const onClick = vi.fn();
    render(<HeroFavButton count={0} aria-label="Избранное" disabled onClick={onClick} />);
    const button = screen.getByRole('button', {
      name: 'Избранное',
      description: '0',
    }) as HTMLButtonElement;
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.querySelector('[data-variant="hero"]')?.textContent).toBe('0');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('свой aria-describedby дополняется счётчиком', () => {
    render(
      <>
        <span id="hint">Товары и поставщики</span>
        <HeroFavButton count={5} aria-label="Избранное" aria-describedby="hint" />
      </>,
    );
    expect(
      screen.getByRole('button', { name: 'Избранное', description: 'Товары и поставщики 5' }),
    ).toBeTruthy();
  });
});
