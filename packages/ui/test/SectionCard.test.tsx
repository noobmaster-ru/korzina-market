// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { SectionCard, SectionText } from '../src/cards/SectionCard.tsx';

afterEach(cleanup);

describe('SectionCard', () => {
  it('раздел с меткой LabelChip и текстом body', () => {
    render(
      <SectionCard label="Описание">
        <SectionText>Единый размер 48-50-52-54-56</SectionText>
      </SectionCard>,
    );
    const label = screen.getByText('Описание');
    expect(label.dataset.variant).toBe('default');
    const text = screen.getByText('Единый размер 48-50-52-54-56');
    expect(text.tagName).toBe('P');
    expect(text.className).toContain('type-body');
    expect(text.className).toContain('text-text-body');
    expect(text.closest('section')?.className).toContain('rounded-24');
  });

  it('ref и className — на корень section', () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(
      <SectionCard label="Описание" ref={ref} className="w-358">
        <SectionText className="text-center">Текст</SectionText>
      </SectionCard>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.tagName).toBe('SECTION');
    expect(ref.current).toBe(root);
    expect(root.className).toContain('w-358');
    expect(screen.getByText('Текст').className).toContain('text-center');
  });
});
