// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { LabelChip } from '../src/misc/LabelChip.tsx';

afterEach(cleanup);

describe('LabelChip', () => {
  it('default: метка секции h 30 на gradient-label-chip, прописные задаёт стиль', () => {
    render(<LabelChip>Описание</LabelChip>);
    const chip = screen.getByText('Описание');
    expect(chip.dataset.variant).toBe('default');
    expect(chip.className).toContain('h-30');
    expect(chip.className).toContain('bg-label-chip');
    // Прописные — в стиле `label-caps`.
    expect(chip.className).toContain('type-label-caps');
    expect(chip.className).toContain('text-label-chip-fg');
  });

  it('accent: «Категории» h 26, текст accent в обычном регистре', () => {
    render(<LabelChip variant="accent">Категории</LabelChip>);
    const chip = screen.getByText('Категории');
    expect(chip.dataset.variant).toBe('accent');
    expect(chip.className).toContain('h-26');
    expect(chip.className).toContain('text-accent');
    expect(chip.className).not.toContain('uppercase');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <LabelChip className="mb-14" id="section-label" ref={ref}>
        Поставщик
      </LabelChip>,
    );
    const chip = screen.getByText('Поставщик');
    expect(ref.current).toBe(chip);
    expect(chip.id).toBe('section-label');
    expect(chip.className).toContain('mb-14');
  });
});
