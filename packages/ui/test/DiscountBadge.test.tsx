// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { discountRedThreshold } from '@tema/ui-tokens';
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiscountBadge, discountLabel, discountTone } from '../src/misc/DiscountBadge.tsx';

afterEach(cleanup);

describe('DiscountBadge', () => {
  it('текст «-N%» с дефисом-минусом, как на скриншоте 9318', () => {
    render(<DiscountBadge percent={33} />);
    const badge = screen.getByText('-33%');
    expect(badge.textContent?.charCodeAt(0)).toBe(0x2d);
    expect(discountLabel(87)).toBe('-87%');
  });

  it('цвет по порогу discountRedThreshold: ниже — lime, от порога — red', () => {
    expect(discountTone(discountRedThreshold - 1)).toBe('lime');
    expect(discountTone(discountRedThreshold)).toBe('red');
    render(
      <>
        <DiscountBadge percent={33} data-testid="lime" />
        <DiscountBadge percent={60} data-testid="red" />
      </>,
    );
    const lime = screen.getByTestId('lime');
    const red = screen.getByTestId('red');
    expect(lime.dataset.tone).toBe('lime');
    expect(lime.className).toContain('recipe-discount-lime');
    expect(red.dataset.tone).toBe('red');
    expect(red.className).toContain('recipe-discount-red');
  });

  it('явный tone перекрывает порог', () => {
    render(<DiscountBadge percent={70} tone="lime" data-testid="badge" />);
    const badge = screen.getByTestId('badge');
    expect(badge.dataset.tone).toBe('lime');
    expect(badge.className).toContain('recipe-discount-lime');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <DiscountBadge
        percent={60}
        className="absolute bottom-[7.5px] left-8"
        aria-label="Скидка 60%"
        ref={ref}
      />,
    );
    const badge = screen.getByLabelText('Скидка 60%');
    expect(ref.current).toBe(badge);
    expect(badge.className).toContain('absolute bottom-[7.5px] left-8');
  });
});
