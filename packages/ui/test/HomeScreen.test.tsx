import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Accordion, AccordionItem } from '../src/cards/Accordion.tsx';
import { CategoryTile } from '../src/cards/CategoryTile.tsx';
import { HotCarousel } from '../src/cards/HotCarousel.tsx';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { HomeScreen } from '../src/screens/home/HomeScreen.tsx';

afterEach(cleanup);

const header = {
  favoritesCount: 3,
  favoritesLabel: 'Избранное',
  search: { placeholder: 'Поиск' },
};
const tiles = [
  <CategoryTile key="a">Поставщики</CategoryTile>,
  <CategoryTile key="b">Акции</CategoryTile>,
];

describe('HomeScreen', () => {
  it('с доступом — «ВАЖНО!» и плитки [9294]', () => {
    render(
      <HomeScreen
        header={header}
        content={{
          mode: 'access',
          info: { badge: 'ВАЖНО!', title: 'Заголовок', children: 'Текст' },
          tiles,
        }}
      />,
    );
    expect(screen.getByText('ВАЖНО!')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Поставщики' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Поиск' })).toBeTruthy();
  });

  it('без доступа — «Оформить подписку», блоки: ТОП товары, плитки, ТОП поставщики, FAQ', () => {
    const onSubscribe = vi.fn();
    render(
      <HomeScreen
        header={header}
        content={{
          mode: 'no-access',
          subscribe: {
            title: 'Подписка',
            children: 'Текст',
            action: 'Оформить подписку',
            onSubscribe,
          },
          topProducts: {
            badge: { icon: 'star', label: 'ТОП' },
            title: 'товары недели',
            onOpenAll: () => {},
            children: <HotCarousel>{null}</HotCarousel>,
          },
          tiles,
          topSuppliers: {
            badge: { icon: 'package', label: 'ТОП' },
            title: 'поставщики недели',
            muted: true,
            children: <p>Поставщики доступны по подписке</p>,
          },
          faq: {
            badge: { label: 'FAQ' },
            title: 'Ответы на вопросы',
            children: (
              <Accordion variant="home">
                <AccordionItem value="order" variant="home" question="Как оформить заказ?">
                  Ответ
                </AccordionItem>
              </Accordion>
            ),
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Оформить подписку' }));
    expect(onSubscribe).toHaveBeenCalledOnce();
    // Порядок (решение заказчика 30.09.2026): ТОП товары → плитки → ТОП поставщики → FAQ.
    const [top, tile, suppliers, faq] = [
      screen.getByRole('heading', { level: 2, name: 'ТОП товары недели' }),
      screen.getByRole('button', { name: 'Акции' }),
      screen.getByRole('heading', { level: 2, name: 'ТОП поставщики недели' }),
      screen.getByRole('heading', { level: 2, name: 'FAQ Ответы на вопросы' }),
    ];
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(top, tile) && follows(tile, suppliers) && follows(suppliers, faq)).toBe(true);
    expect(screen.getByText('Поставщики доступны по подписке')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Как оформить заказ?' })).toBeTruthy();
  });

  it('без горячих товаров — без блока «ТОП товары»', () => {
    render(
      <HomeScreen
        header={header}
        content={{
          mode: 'no-access',
          subscribe: { title: 'Подписка', children: 'Текст', action: 'Оформить подписку' },
          tiles,
        }}
      />,
    );
    expect(screen.queryByRole('heading', { name: /товары недели/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Поставщики' })).toBeTruthy();
  });

  it('поиск — выдача и подвал вместо карточек и плиток [9319]', () => {
    render(
      <HomeScreen
        header={header}
        content={{
          mode: 'search',
          results: [<span key="r">Штаны</span>],
          footer: <span>Ещё</span>,
        }}
      />,
    );
    expect(screen.getByRole('listitem').textContent).toBe('Штаны');
    expect(screen.getByText('Ещё')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Поставщики' })).toBeNull();
  });

  it('пустая выдача — текст вместо сетки', () => {
    render(
      <HomeScreen
        header={header}
        content={{ mode: 'search', results: null, stateText: 'Ничего не нашлось.' }}
      />,
    );
    expect(screen.getByText('Ничего не нашлось.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('без контента (данных старта ещё нет) — только хедер; ref — скролл-контейнер', () => {
    const ref = createRef<HTMLDivElement>();
    const onFavoritesClick = vi.fn();
    render(<HomeScreen ref={ref} header={{ ...header, onFavoritesClick }} />);
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
    expect(
      screen.queryAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Избранное']);
    fireEvent.click(screen.getByRole('button', { name: 'Избранное' }));
    expect(onFavoritesClick).toHaveBeenCalledOnce();
  });
});
