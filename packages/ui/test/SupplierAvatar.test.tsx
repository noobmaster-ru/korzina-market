// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { SupplierAvatar } from '../src/cards/SupplierAvatar.tsx';

afterEach(cleanup);

describe('SupplierAvatar', () => {
  it('картинка декоративная по умолчанию: пустой alt, квадрат 70,33 с рамкой', () => {
    const { container } = render(<SupplierAvatar src="/a.png" />);
    const root = container.firstElementChild as HTMLElement;
    const img = root.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/a.png');
    expect(img?.getAttribute('alt')).toBe('');
    expect(root.dataset.shape).toBe('square');
    expect(root.dataset.state).toBe('image');
    expect(root.className).toContain('size-[70.33px]');
    expect(root.querySelector('svg')).toBeNull();
  });

  it('источники <picture> — AVIF, затем WebP (§5.3); лениво, первый экран — сразу', () => {
    const photo = {
      src: '/img/a.webp',
      srcSet: '/img/a@2x.webp 2x, /img/a@3x.webp 3x',
      sources: [
        { type: 'image/avif', srcSet: '/img/a@2x.avif 2x, /img/a@3x.avif 3x' },
        { type: 'image/webp', srcSet: '/img/a@2x.webp 2x, /img/a@3x.webp 3x' },
      ],
    };
    const { container, rerender } = render(<SupplierAvatar src={photo} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.dataset.state).toBe('image');
    const types = [...root.querySelectorAll('picture source')].map((s) => s.getAttribute('type'));
    expect(types).toEqual(['image/avif', 'image/webp']);
    expect(root.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    rerender(<SupplierAvatar src={photo} priority />);
    expect(root.querySelector('img')?.getAttribute('loading')).toBe('eager');
    expect(root.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
  });

  it('портрет по умолчанию — пропорции 9317, 49,67×70 с рамкой; подпись картинки — пропсом', () => {
    const { container } = render(<SupplierAvatar src="/p.png" shape="portrait" alt="ISMAT" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.dataset.shape).toBe('portrait');
    expect(root.className).toContain('h-70');
    expect(Number.parseFloat(root.style.width)).toBeCloseTo(49.67, 2);
    expect(root.querySelector('img')?.getAttribute('alt')).toBe('ISMAT');
  });

  it('портрет: ширина по пропорциям фото (высота 68 + рамка), у квадрата пропорции не действуют', () => {
    const { container, rerender } = render(
      <SupplierAvatar src="/p.png" shape="portrait" aspectRatio={1} style={{ marginTop: 4 }} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.width).toBe('70px');
    expect(root.style.marginTop).toBe('4px');
    rerender(<SupplierAvatar src="/p.png" shape="portrait" aspectRatio={2} />);
    expect(root.style.width).toBe('138px');
    rerender(<SupplierAvatar src="/p.png" shape="square" aspectRatio={2} />);
    expect(root.style.width).toBe('');
    expect(root.className).toContain('size-[70.33px]');
  });

  it('без картинки — плейсхолдер: иконка store 24 со штрихом 2, скрыта от скринридера', () => {
    const { container } = render(<SupplierAvatar src={null} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.dataset.state).toBe('placeholder');
    expect(root.querySelector('img')).toBeNull();
    const svg = root.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe(String(icons.supplierAvatarPlaceholder.size));
    expect(svg?.getAttribute('stroke-width')).toBe('2');
    expect(root.className).toContain('bg-avatar-placeholder');
    expect(root.className).toContain(`text-${icons.supplierAvatarPlaceholder.color}`);
  });

  it('ref, className и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    const { container } = render(
      <SupplierAvatar src="/a.png" ref={ref} className="ml-4" data-testid="avatar" />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root.className).toContain('ml-4');
    expect(root.dataset.testid).toBe('avatar');
  });
});
