// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { Info } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { NoteCard } from '../src/cards/NoteCard.tsx';

afterEach(cleanup);

const NOTE = 'Отмена отключает будущие автоматические списания.';

describe('NoteCard', () => {
  it('заметка — aside с текстом; щит скрыт от скринридера', () => {
    render(<NoteCard>{NOTE}</NoteCard>);
    const note = screen.getByRole('complementary');
    expect(note.textContent).toBe(NOTE);
    const svg = note.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('class')).toContain('lucide-shield-check');
  });

  it('токены заметки: note-bg, note-border, note-fg, r note-card', () => {
    render(<NoteCard>{NOTE}</NoteCard>);
    const note = screen.getByRole('complementary');
    for (const cls of ['bg-note', 'border-note-border', 'rounded-note-card']) {
      expect(note.className).toContain(cls);
    }
    expect(screen.getByText(NOTE).className).toContain('text-note-fg');
  });

  it('своя иконка, ref и className', () => {
    const ref = createRef<HTMLElement>();
    render(
      <NoteCard icon={Info} ref={ref} className="mt-14">
        {NOTE}
      </NoteCard>,
    );
    const note = screen.getByRole('complementary');
    expect(ref.current).toBe(note);
    expect(note.className).toContain('mt-14');
    expect(note.querySelector('svg')?.getAttribute('class')).toContain('lucide-info');
  });
});
