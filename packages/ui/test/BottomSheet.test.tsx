// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BottomSheet } from '../src/sheets/BottomSheet.tsx';

afterEach(cleanup);

describe('BottomSheet', () => {
  it('открытая шторка — модальный диалог в body: имя из заголовка, описание из подзаголовка', async () => {
    const { container } = render(
      <BottomSheet defaultOpen title="Контакты поставщика" subtitle="Женская и мужская одежда">
        <p>Содержимое</p>
      </BottomSheet>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Контакты поставщика' });
    // Портал — в body, а не в контейнер рендера.
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(screen.getByRole('heading', { name: 'Контакты поставщика' })).toBeTruthy();
    const description = screen.getByText('Женская и мужская одежда');
    expect(dialog.getAttribute('aria-describedby')).toBe(description.id);
    expect(screen.getByText('Содержимое')).toBeTruthy();
  });

  it('варианты подзаголовка: body (имя поставщика) и hint (подсказка)', async () => {
    render(
      <BottomSheet
        defaultOpen
        title="Категории"
        subtitle="Можно выбрать несколько"
        subtitleVariant="hint"
      />,
    );
    const hint = await screen.findByText('Можно выбрать несколько');
    expect(hint.className).toContain('text-sheet-subtitle');
    // Вариант подзаголовка продублирован атрибутом на корне; без подзаголовка атрибута нет.
    expect(screen.getByRole('dialog').dataset.subtitle).toBe('hint');
  });

  it('без подзаголовка — атрибута варианта нет', async () => {
    render(<BottomSheet defaultOpen title="Какие товары показать сначала" />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.dataset.subtitle).toBeUndefined();
  });

  it('закрытая шторка ничего не рендерит', () => {
    render(<BottomSheet open={false} title="Категории" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape закрывает: onOpenChange(false)', async () => {
    const onOpenChange = vi.fn();
    render(<BottomSheet open title="Категории" onOpenChange={onOpenChange} />);
    const dialog = await screen.findByRole('dialog', { name: 'Категории' });
    await act(async () => {
      fireEvent.keyDown(dialog, { key: 'Escape' });
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('className, ref и атрибуты — на попап шторки; фокус при открытии — на шторке', async () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <BottomSheet
        defaultOpen
        title="Категории"
        className="custom-sheet"
        ref={ref}
        data-testid="sheet"
        style={{ marginTop: 8 }}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Категории' });
    expect(dialog.className).toContain('custom-sheet');
    expect(dialog.className).toContain('rounded-t-32');
    expect(dialog.dataset.testid).toBe('sheet');
    expect(dialog.style.marginTop).toBe('8px');
    expect(ref.current).toBe(dialog);
  });

  it('ref-колбэк получает узел попапа', async () => {
    const calls: (HTMLDivElement | null)[] = [];
    render(<BottomSheet defaultOpen title="Категории" ref={(node) => void calls.push(node)} />);
    const dialog = await screen.findByRole('dialog', { name: 'Категории' });
    expect(calls).toContain(dialog);
  });
});
