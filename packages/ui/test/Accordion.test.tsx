// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Accordion, AccordionItem } from '../src/cards/Accordion.tsx';

afterEach(cleanup);

function Faq({ open = [] as string[] }) {
  return (
    <Accordion defaultValue={open} className="px-16">
      <AccordionItem value="order" question="Как оформить заказ?">
        <p>БАЗА — это каталог поставщиков, а не интернет-магазин.</p>
        <ul>
          <li>Откройте пост поставщика.</li>
        </ul>
      </AccordionItem>
      <AccordionItem value="delivery" question="Почему доставка платная?">
        <p>Мы не занимаемся доставкой товаров.</p>
      </AccordionItem>
    </Accordion>
  );
}

describe('Accordion / AccordionItem', () => {
  it('вопросы — кнопки в заголовках h3; закрытые: aria-expanded=false, ответа нет', () => {
    render(<Faq />);
    const trigger = screen.getByRole('button', { name: 'Как оформить заказ?' });
    expect(trigger.closest('h3')).toBeTruthy();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Мы не занимаемся доставкой товаров.')).toBeNull();
  });

  it('defaultValue раскрывает пункт; ответ — абзацы и список', () => {
    render(<Faq open={['order']} />);
    const trigger = screen.getByRole('button', { name: 'Как оформить заказ?' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('БАЗА — это каталог поставщиков, а не интернет-магазин.')).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toBe('Откройте пост поставщика.');
  });

  it('несколько пунктов раскрыты одновременно (§12.7)', () => {
    render(<Faq open={['order']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Почему доставка платная?' }));
    expect(
      screen.getByRole('button', { name: 'Как оформить заказ?' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      screen
        .getByRole('button', { name: 'Почему доставка платная?' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Как оформить заказ?' }));
    expect(
      screen.getByRole('button', { name: 'Как оформить заказ?' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('шеврон 20 из токена скрыт и поворачивается у раскрытого; анимация учитывает reduced motion', () => {
    render(<Faq open={['order']} />);
    const trigger = screen.getByRole('button', { name: 'Как оформить заказ?' });
    const svg = trigger.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe(String(icons.accordion.size));
    expect(svg?.getAttribute('class')).toContain('group-data-panel-open:rotate-180');
    expect(trigger.hasAttribute('data-panel-open')).toBe(true);
    const panel = document.querySelector('[role="region"]');
    expect(panel?.className).toContain('motion-reduce:transition-none');
  });

  it('недоступный пункт не раскрывается', () => {
    render(
      <Accordion>
        <AccordionItem value="a" question="Вопрос" disabled>
          <p>Ответ</p>
        </AccordionItem>
      </Accordion>,
    );
    const trigger = screen.getByRole('button', { name: 'Вопрос' });
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Ответ')).toBeNull();
  });

  it('ref корня и пункта пробрасываются на их элементы', () => {
    const rootRef = createRef<HTMLDivElement>();
    const itemRef = createRef<HTMLDivElement>();
    const { container } = render(
      <Accordion ref={rootRef}>
        <AccordionItem value="a" question="Вопрос" ref={itemRef}>
          <p>Ответ</p>
        </AccordionItem>
      </Accordion>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(rootRef.current).toBe(root);
    expect(itemRef.current).toBe(root.firstElementChild);
    expect(itemRef.current?.contains(screen.getByRole('button', { name: 'Вопрос' }))).toBe(true);
  });

  it('className корня и пункта пробрасываются', () => {
    const { container } = render(
      <Accordion className="mt-22">
        <AccordionItem value="a" question="Вопрос" className="shadow-none">
          <p>Ответ</p>
        </AccordionItem>
      </Accordion>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('mt-22');
    expect(root.className).toContain('gap-10');
    const item = root.firstElementChild as HTMLElement;
    expect(item.className).toContain('shadow-none');
    expect(item.className).toContain('bg-faq-card-bg');
  });

  it('вариант home [9454]: зазор 9, пункт в рамке без тени, вопрос крупнее, шеврон серый', () => {
    const { container } = render(
      <Accordion variant="home">
        <AccordionItem value="a" variant="home" question="Как оформить заказ?">
          <p>Ответ</p>
        </AccordionItem>
      </Accordion>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('gap-9');
    const item = root.firstElementChild as HTMLElement;
    expect(item.className).toContain('border-divider');
    expect(item.className).not.toContain('shadow-card');
    expect(screen.getByText('Как оформить заказ?').className).toContain('type-faq-q-home');
    const chevron = screen
      .getByRole('button', { name: 'Как оформить заказ?' })
      .querySelector('svg');
    expect(chevron?.getAttribute('class')).toContain('text-text-state-desc');
  });
});
