// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { StatusChip } from '../src/misc/StatusChip.tsx';

afterEach(cleanup);

describe('StatusChip', () => {
  it('success по умолчанию: «Оплачен» на success-bg, h 29', () => {
    render(<StatusChip>Оплачен</StatusChip>);
    const chip = screen.getByText('Оплачен');
    expect(chip.dataset.variant).toBe('success');
    expect(chip.className).toContain('bg-success-bg');
    expect(chip.className).toContain('text-success-fg');
    expect(chip.className).toContain('h-29');
  });

  it('neutral: «Неактивен» на chip-inactive-bg', () => {
    render(<StatusChip variant="neutral">Неактивен</StatusChip>);
    const chip = screen.getByText('Неактивен');
    expect(chip.dataset.variant).toBe('neutral');
    expect(chip.className).toContain('bg-chip-inactive-bg');
    expect(chip.className).toContain('text-chip-inactive-fg');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <StatusChip className="ml-auto" role="status" ref={ref}>
        Оплачен
      </StatusChip>,
    );
    const chip = screen.getByRole('status');
    expect(ref.current).toBe(chip);
    expect(chip.className).toContain('ml-auto');
    expect(chip.textContent).toBe('Оплачен');
  });
});
