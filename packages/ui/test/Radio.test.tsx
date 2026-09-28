// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { sizes } from '@tema/ui-tokens';
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Radio } from '../src/controls/Radio.tsx';

afterEach(cleanup);

describe('Radio', () => {
  it('визуальный кружок: скрыт от скринридера (роль radio и aria-checked — у строки RadioRow)', () => {
    render(<Radio checked={false} data-testid="radio" />);
    const radio = screen.getByTestId('radio');
    expect(radio.tagName).toBe('SPAN');
    expect(radio.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('выключен: data-state="off", кольцо 2 radio-off, Ø22 из токена', () => {
    render(<Radio checked={false} data-testid="radio" />);
    const radio = screen.getByTestId('radio');
    expect(radio.dataset.state).toBe('off');
    expect(radio.className).toContain(`size-${sizes.radio.size}`);
    expect(radio.className).toContain(`border-${sizes.radio.offRing}`);
    expect(radio.className).toContain('border-radio-off');
  });

  it('включён: data-state="on", кольцо 7 radio-on через вариант data-state', () => {
    render(<Radio checked data-testid="radio" />);
    const radio = screen.getByTestId('radio');
    expect(radio.dataset.state).toBe('on');
    expect(radio.className).toContain(`data-[state=on]:border-${sizes.radio.onRing}`);
    expect(radio.className).toContain('data-[state=on]:border-radio-on');
  });

  it('ref как проп и className пробрасываются', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<Radio checked={false} ref={ref} className="ml-auto" data-testid="radio" />);
    const radio = screen.getByTestId('radio');
    expect(ref.current).toBe(radio);
    expect(radio.className).toContain('ml-auto');
  });
});
