// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { StateDesc, StateTitle } from '../src/misc/StateText.tsx';

afterEach(cleanup);

describe('StateTitle / StateDesc', () => {
  it('заголовок-состояние — h2 в стиле state-title, обрезан до cap', () => {
    render(<StateTitle>Нет активного доступа</StateTitle>);
    const title = screen.getByRole('heading', { level: 2, name: 'Нет активного доступа' });
    expect(title.className).toContain('type-state-title');
    expect(title.className).toContain('text-text-strong');
    expect(title.className).toContain('trim-cap');
  });

  it('абзац — p цвета text-state-desc, строки 18', () => {
    render(<StateDesc>Текущий доступ к каталогу неактивен.</StateDesc>);
    const desc = screen.getByText('Текущий доступ к каталогу неактивен.');
    expect(desc.tagName).toBe('P');
    expect(desc.className).toContain('text-text-state-desc');
    // 13,5/700/18 — стиль `state-desc` по замеру.
    expect(desc.className).toContain('type-state-desc');
  });

  it('ref, className и атрибуты пробрасываются', () => {
    const titleRef = createRef<HTMLHeadingElement>();
    const descRef = createRef<HTMLParagraphElement>();
    render(
      <>
        <StateTitle ref={titleRef} className="mt-10" id="state">
          Заголовок
        </StateTitle>
        <StateDesc ref={descRef} className="mt-20">
          Абзац
        </StateDesc>
      </>,
    );
    expect(titleRef.current?.id).toBe('state');
    expect(titleRef.current?.className).toContain('mt-10');
    expect(descRef.current?.className).toContain('mt-20');
  });
});
