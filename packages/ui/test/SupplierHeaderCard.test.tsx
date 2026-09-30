// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SupplierHeaderCard,
  SupplierHeaderCardSkeleton,
} from '../src/cards/SupplierHeaderCard.tsx';

afterEach(cleanup);

describe('SupplierHeaderCard', () => {
  it('«Назад», портретный аватар, имя — заголовок страницы (h1), описание', () => {
    const { container } = render(
      <SupplierHeaderCard
        name="К Б 2А-34 Женская одежда ISMAT"
        description="Прямой поставщик ТК Садовод КОРПУС Б 2А-34"
        avatarSrc="/p.png"
        backLabel="Назад"
      />,
    );
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 1, name: 'К Б 2А-34 Женская одежда ISMAT' }),
    ).toBeTruthy();
    expect(screen.getByText('Прямой поставщик ТК Садовод КОРПУС Б 2А-34').tagName).toBe('P');
    const avatar = container.querySelector('[data-shape]') as HTMLElement;
    expect(avatar.dataset.shape).toBe('portrait');
    expect(avatar.querySelector('img')?.getAttribute('src')).toBe('/p.png');
  });

  it('пропорции аватара уходят в портрет', () => {
    const { container } = render(
      <SupplierHeaderCard
        name="MAZARINI"
        avatarSrc="/m.png"
        avatarAspectRatio={1}
        backLabel="Назад"
      />,
    );
    const avatar = container.querySelector('[data-shape="portrait"]') as HTMLElement;
    expect(avatar.style.width).toBe('70px');
  });

  it('загрузка: та же карточка, «Назад» работает, имени нет, aria-busy', () => {
    const onBack = vi.fn();
    const { container } = render(<SupplierHeaderCardSkeleton backLabel="Назад" onBack={onBack} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(root.querySelectorAll('[data-variant="loading"]').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('без описания — блока нет, поле снизу больше [9462]; без аватара — плейсхолдер', () => {
    const { container, rerender } = render(
      <SupplierHeaderCard name="VIBESHOP" backLabel="Назад" />,
    );
    expect(container.querySelector('p')).toBeNull();
    expect(container.querySelector('[data-state="placeholder"]')).not.toBeNull();
    const card = () => (container.firstElementChild as HTMLElement).className;
    expect(card()).toContain('pb-[31.67px]');
    rerender(<SupplierHeaderCard name="VIBESHOP" description="Описание" backLabel="Назад" />);
    expect(card()).toContain('pb-[17.9px]');
    expect(card()).not.toContain('pb-[31.67px]');
  });

  it('нажатие «Назад» — onBack; ref и className — на корень', () => {
    const onBack = vi.fn();
    const ref = createRef<HTMLElement>();
    const { container } = render(
      <SupplierHeaderCard
        name="VIBESHOP"
        backLabel="Назад"
        onBack={onBack}
        ref={ref}
        className="mx-16"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('mx-16');
  });
});
