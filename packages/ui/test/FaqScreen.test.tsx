import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccordionItem, AccordionItemSkeleton } from '../src/cards/Accordion.tsx';
import { FaqScreen } from '../src/screens/profile/FaqScreen.tsx';

afterEach(cleanup);

const base = {
  title: 'FAQ',
  backLabel: 'Назад',
  subtitle: 'Короткие ответы о каталоге, поставщиках и подписке.',
};

const items = (
  <>
    <AccordionItem value="order" question="Как оформить заказ?">
      <p>Все заказы оформляются напрямую у поставщиков.</p>
    </AccordionItem>
    <AccordionItem value="delivery" question="Почему доставка платная?">
      <p>Мы не занимаемся доставкой товаров.</p>
    </AccordionItem>
  </>
);

describe('FaqScreen', () => {
  it('шапка C, подзаголовок и пункты [9306]; «назад» — наружу', () => {
    const onBack = vi.fn();
    render(
      <FaqScreen {...base} onBack={onBack} accordion={{ defaultValue: ['order'] }}>
        {items}
      </FaqScreen>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'FAQ' })).toBeTruthy();
    expect(screen.getByText(base.subtitle)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();

    // Раскрыт пункт из `defaultValue`, второй — закрыт; раскрыть можно несколько сразу.
    const order = screen.getByRole('button', { name: 'Как оформить заказ?' });
    const delivery = screen.getByRole('button', { name: 'Почему доставка платная?' });
    expect(order.getAttribute('aria-expanded')).toBe('true');
    expect(delivery.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(delivery);
    expect(order.getAttribute('aria-expanded')).toBe('true');
    expect(delivery.getAttribute('aria-expanded')).toBe('true');
  });

  it('загрузка — колонка скелетонов занята, аккордеона нет', () => {
    render(
      <FaqScreen {...base} busy>
        <AccordionItemSkeleton />
        <AccordionItemSkeleton />
      </FaqScreen>,
    );
    expect(document.querySelector('[aria-busy="true"]')?.children).toHaveLength(2);
    expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
  });

  it('текст состояния — вместо списка, шапка и подзаголовок остаются', () => {
    render(<FaqScreen {...base} stateText="Не удалось загрузить." />);
    expect(screen.getByText('Не удалось загрузить.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'FAQ' })).toBeTruthy();
    expect(screen.getByText(base.subtitle)).toBeTruthy();
  });
});
