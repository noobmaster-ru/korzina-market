// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Skeleton } from '../src/misc/Skeleton.tsx';

afterEach(cleanup);

describe('Skeleton', () => {
  it('loading по умолчанию: шиммер `skeleton`, декор скрыт от скринридера', () => {
    render(<Skeleton data-testid="sk" className="h-[219.33px] w-180 rounded-16" />);
    const sk = screen.getByTestId('sk');
    expect(sk.dataset.variant).toBe('loading');
    expect(sk.dataset.shape).toBe('rect');
    expect(sk.getAttribute('aria-hidden')).toBe('true');
    expect(sk.className).toContain('skeleton');
    expect(sk.className).toContain('rounded-16');
    expect(sk.className).not.toContain('rounded-round');
  });

  it('circle: радиус 50%', () => {
    render(<Skeleton data-testid="sk" shape="circle" className="size-44" />);
    const sk = screen.getByTestId('sk');
    expect(sk.dataset.shape).toBe('circle');
    expect(sk.className).toContain('rounded-round');
  });

  it('placeholder: статичная заливка без шиммера', () => {
    render(<Skeleton data-testid="sk" variant="placeholder" />);
    const sk = screen.getByTestId('sk');
    expect(sk.dataset.variant).toBe('placeholder');
    expect(sk.className).toContain('bg-placeholder');
    expect(sk.className).not.toMatch(/\bskeleton\b/);
    expect(sk.getAttribute('aria-hidden')).toBe('true');
  });

  it('placeholder с подписью — изображение с доступным именем', () => {
    render(<Skeleton variant="placeholder" aria-label="Рубашка" />);
    const img = screen.getByRole('img', { name: 'Рубашка' });
    expect(img.getAttribute('aria-hidden')).toBeNull();
  });

  it('ref как проп и атрибуты пробрасываются', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Skeleton ref={ref} data-testid="sk" style={{ width: 10 }} />);
    const sk = screen.getByTestId('sk');
    expect(ref.current).toBe(sk);
    expect(sk.style.width).toBe('10px');
  });
});
