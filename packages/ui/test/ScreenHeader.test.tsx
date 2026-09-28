import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ArrowUpDown } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IconButton } from '../src/controls/IconButton.tsx';
import { PageSubtitle, ScreenHeader } from '../src/navigation/ScreenHeader.tsx';

afterEach(cleanup);

describe('ScreenHeader', () => {
  it('A по умолчанию: header, кнопка «назад» 44, заголовок h1 слева, действие справа', () => {
    const onBack = vi.fn();
    render(
      <ScreenHeader
        title="Блузки и рубашки"
        backLabel="Назад"
        onBack={onBack}
        action={<IconButton icon={ArrowUpDown} aria-label="Сортировка" />}
      />,
    );
    const header = screen.getByRole('banner');
    expect(header.dataset.variant).toBe('A');
    const back = screen.getByRole('button', { name: 'Назад' });
    expect(back.dataset.size).toBe('44');
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
    const title = screen.getByRole('heading', { level: 1, name: 'Блузки и рубашки' });
    expect(title.className).toContain('truncate');
    const buttons = screen.getAllByRole('button');
    expect(buttons.at(-1)?.getAttribute('aria-label')).toBe('Сортировка');
  });

  it('B: заголовок по центру поверх строки с симметричными полями', () => {
    render(<ScreenHeader variant="B" title="Рубашка" backLabel="Назад" />);
    const title = screen.getByRole('heading', { name: 'Рубашка' });
    expect(title.className).toContain('absolute');
    expect(title.className).toContain('inset-x-64');
    expect(title.className).toContain('text-center');
  });

  it('C: кнопка 42, заголовок по центру; действие не выводится', () => {
    render(
      <ScreenHeader
        variant="C"
        title="Настройки"
        backLabel="Назад"
        action={<IconButton icon={ArrowUpDown} aria-label="Лишнее" />}
      />,
    );
    expect(screen.getByRole('button', { name: 'Назад' }).dataset.size).toBe('42');
    expect(screen.queryByRole('button', { name: 'Лишнее' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Настройки' }).className).toContain(
      'type-title-page',
    );
  });

  it('className, ref и атрибуты — на корень', () => {
    const ref = createRef<HTMLElement>();
    render(
      <ScreenHeader title="Акции" backLabel="Назад" className="mt-15" ref={ref} id="header" />,
    );
    const header = screen.getByRole('banner');
    expect(ref.current).toBe(header);
    expect(header.className).toContain('mt-15');
    expect(header.id).toBe('header');
  });
});

describe('PageSubtitle', () => {
  it('абзац по центру, `text-muted-2`; className пробрасывается', () => {
    render(<PageSubtitle className="mt-8">Короткие ответы</PageSubtitle>);
    const p = screen.getByText('Короткие ответы');
    expect(p.tagName).toBe('P');
    expect(p.className).toContain('text-center');
    expect(p.className).toContain('text-text-muted-2');
    expect(p.className).toContain('mt-8');
  });
});
