// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EmptyState } from '../src/misc/EmptyState.tsx';

afterEach(cleanup);

describe('EmptyState', () => {
  it('абзац по центру, `body` и цвет `text-subtle`', () => {
    render(<EmptyState>В избранном пока пусто</EmptyState>);
    const p = screen.getByText('В избранном пока пусто');
    expect(p.tagName).toBe('P');
    expect(p.className).toContain('type-body');
    expect(p.className).toContain('text-center');
    expect(p.className).toContain('text-text-subtle');
  });

  it('ref как проп, className и атрибуты пробрасываются', () => {
    const ref = createRef<HTMLParagraphElement>();
    render(
      <EmptyState ref={ref} className="mt-100" role="status">
        В избранном пока пусто
      </EmptyState>,
    );
    const p = screen.getByRole('status');
    expect(ref.current).toBe(p);
    expect(p.className).toContain('mt-100');
  });
});
