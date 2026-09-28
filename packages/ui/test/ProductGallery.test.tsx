// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductGallery, ProductGallerySkeleton } from '../src/cards/ProductGallery.tsx';

afterEach(cleanup);

const photos = ['/1.webp', '/2.webp', '/3.webp', '/4.webp', '/5.webp'];

describe('ProductGallery', () => {
  it('карусель со слайдами «n / N», фото с альтернативным текстом', () => {
    render(<ProductGallery photos={photos} alt="Рубашка" />);
    expect(screen.getAllByRole('img', { name: 'Рубашка' })).toHaveLength(5);
    const slides = document.querySelectorAll('[aria-roledescription="slide"]');
    expect(slides).toHaveLength(5);
    expect(slides[0]?.getAttribute('aria-label')).toBe('1 / 5');
    expect(document.querySelector('[aria-roledescription="carousel"]')).toBeTruthy();
  });

  it('карусель — область с подписью в порядке табуляции, листается ←/→', () => {
    render(<ProductGallery photos={photos} alt="Рубашка" />);
    const region = screen.getByRole('region', { name: 'Рубашка' });
    expect(region.getAttribute('tabindex')).toBe('0');
    // Стрелки обрабатываются (событие погашено), остальные клавиши — нет.
    expect(fireEvent.keyDown(region, { key: 'ArrowRight' })).toBe(false);
    expect(fireEvent.keyDown(region, { key: 'ArrowLeft' })).toBe(false);
    expect(fireEvent.keyDown(region, { key: 'Enter' })).toBe(true);
  });

  it('точки lg: текущая — startIndex (на 9301 открыто второе фото)', () => {
    const { container } = render(<ProductGallery photos={photos} alt="Рубашка" startIndex={1} />);
    const pill = container.querySelector('[data-size="lg"]') as HTMLElement;
    const states = [...pill.querySelectorAll('[data-state]')].map(
      (d) => (d as HTMLElement).dataset.state,
    );
    expect(states).toEqual(['off', 'on', 'off', 'off', 'off']);
  });

  it('одно фото — без точек; без фото — заглушка', () => {
    const { container, rerender } = render(<ProductGallery photos={['/1.webp']} alt="Рубашка" />);
    expect(container.querySelector('[data-size="lg"]')).toBeNull();
    rerender(<ProductGallery photos={[]} alt="Рубашка" />);
    expect(screen.getByRole('img', { name: 'Рубашка' }).dataset.variant).toBe('placeholder');
  });

  it('слой выше PriceCard (z-gallery), 362×532; ref и className пробрасываются', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <ProductGallery photos={photos} alt="Рубашка" ref={ref} className="mt-8" />,
    );
    const root = container.firstElementChild as HTMLDivElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('z-gallery');
    expect(root.className).toContain('w-362');
    expect(root.className).toContain('h-532');
    expect(root.className).toContain('mt-8');
  });
});

describe('ProductGallerySkeleton', () => {
  it('скелетон с шиммером в боксе галереи, скрыт от скринридера; ref и className', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(<ProductGallerySkeleton ref={ref} className="mt-8" />);
    const root = container.firstElementChild as HTMLDivElement;
    expect(ref.current).toBe(root);
    expect(root.dataset.variant).toBe('loading');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    for (const cls of ['h-532', 'w-362', 'rounded-22', 'border-border-gallery', 'mt-8']) {
      expect(root.className).toContain(cls);
    }
  });
});
