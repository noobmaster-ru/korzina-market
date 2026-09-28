// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ImportantPill } from '../src/misc/ImportantPill.tsx';

afterEach(cleanup);

describe('ImportantPill', () => {
  it('«ВАЖНО!» на important-bg / -fg, h 23', () => {
    render(<ImportantPill>ВАЖНО!</ImportantPill>);
    const pill = screen.getByText('ВАЖНО!');
    expect(pill.className).toContain('bg-important-bg');
    expect(pill.className).toContain('text-important-fg');
    expect(pill.className).toContain('h-23');
    // Прописные — в стиле `caption-caps`.
    expect(pill.className).toContain('type-caption-caps');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <ImportantPill className="absolute top-16 right-16" aria-hidden ref={ref}>
        ВАЖНО!
      </ImportantPill>,
    );
    const pill = screen.getByText('ВАЖНО!');
    expect(ref.current).toBe(pill);
    expect(pill.getAttribute('aria-hidden')).toBe('true');
    expect(pill.className).toContain('absolute top-16 right-16');
  });
});
