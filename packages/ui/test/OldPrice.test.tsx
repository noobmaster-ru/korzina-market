// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { OldPrice } from '../src/misc/OldPrice.tsx';

afterEach(cleanup);

describe('OldPrice', () => {
  it('корень — <s> с зачёркиванием 2 px, текст — отформатированная цена', () => {
    render(<OldPrice>1 500 ₽</OldPrice>);
    const price = screen.getByText('1 500 ₽');
    expect(price.tagName).toBe('S');
    // Зачёркивание 2 px — в стиле `price-old`, цвет линии — `price-old-strike`.
    expect(price.className).toContain('type-price-old');
    expect(price.className).toContain('decoration-price-old-strike');
    expect(price.className).toContain('whitespace-nowrap');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLElement>();
    render(
      <OldPrice className="ml-8" aria-label="Старая цена 1 500 ₽" ref={ref}>
        1 500 ₽
      </OldPrice>,
    );
    const price = screen.getByLabelText('Старая цена 1 500 ₽');
    expect(ref.current).toBe(price);
    expect(price.className).toContain('ml-8');
  });
});
