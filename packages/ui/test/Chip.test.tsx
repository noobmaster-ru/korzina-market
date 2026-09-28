// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Chip } from '../src/misc/Chip.tsx';

afterEach(cleanup);

describe('Chip', () => {
  it('tg: текст и иконка badge-check 14, скрытая от скринридера', () => {
    render(<Chip variant="tg">Telegram</Chip>);
    const text = screen.getByText('Telegram');
    const chip = text.parentElement as HTMLElement;
    expect(chip.dataset.variant).toBe('tg');
    expect(chip.className).toContain('bg-chip-tg-bg');
    expect(chip.className).toContain('text-chip-tg-fg');
    const svg = chip.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe('14');
  });

  it('neutral по умолчанию: без иконки, h 26, текст режется «…»', () => {
    render(<Chip>@noobmaster_rus</Chip>);
    const text = screen.getByText('@noobmaster_rus');
    const chip = text.parentElement as HTMLElement;
    expect(chip.dataset.variant).toBe('neutral');
    expect(chip.className).toContain('bg-chip-bg');
    expect(chip.className).toContain('h-26');
    expect(chip.className).toContain('min-w-0');
    expect(chip.querySelector('svg')).toBeNull();
    expect(text.className).toContain('truncate');
    expect(text.className).toContain('type-micro');
  });

  it('className, ref и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <Chip variant="tg" className="ml-7" title="Платформа" ref={ref}>
        Telegram
      </Chip>,
    );
    const chip = screen.getByTitle('Платформа');
    expect(ref.current).toBe(chip);
    expect(chip.className).toContain('ml-7');
  });
});
