// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InfoPlaque } from '../src/misc/InfoPlaque.tsx';

afterEach(cleanup);

describe('InfoPlaque', () => {
  it('плашка — абзац по центру на токенах info-plaque, r plaque', () => {
    render(<InfoPlaque>Автопродление выключено. Текущий доступ не изменится.</InfoPlaque>);
    const plaque = screen.getByText('Автопродление выключено. Текущий доступ не изменится.');
    expect(plaque.tagName).toBe('P');
    for (const cls of ['bg-info-plaque', 'rounded-plaque', 'text-center', 'text-text-state-desc']) {
      expect(plaque.className).toContain(cls);
    }
  });

  it('ref и className пробрасываются', () => {
    const ref = createRef<HTMLParagraphElement>();
    render(
      <InfoPlaque ref={ref} className="mt-18">
        Текст
      </InfoPlaque>,
    );
    expect(ref.current?.className).toContain('mt-18');
    expect(ref.current?.textContent).toBe('Текст');
  });
});
