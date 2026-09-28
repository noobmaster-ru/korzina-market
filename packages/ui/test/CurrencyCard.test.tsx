// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CurrencyCard } from '../src/cards/CurrencyCard.tsx';
import type { SegmentedOption } from '../src/controls/SegmentedControl.tsx';

afterEach(cleanup);

type Currency = 'RUB' | 'KZT';
const OPTIONS = [
  { value: 'RUB', label: 'RUB', symbol: '₽' },
  { value: 'KZT', label: 'KZT', symbol: '₸' },
] as const satisfies readonly [SegmentedOption<Currency>, SegmentedOption<Currency>];

function renderCard(props: Partial<Parameters<typeof CurrencyCard<Currency>>[0]> = {}) {
  return render(
    <CurrencyCard<Currency>
      title="Валюта товаров"
      caption="Цены каталога"
      rate="1 ₽ = 5,94 ₸"
      options={OPTIONS}
      value="RUB"
      {...props}
    />,
  );
}

describe('CurrencyCard', () => {
  it('заголовок называет группу сегментов; подпись и курс на месте', () => {
    renderCard();
    const title = screen.getByRole('heading', { name: 'Валюта товаров' });
    expect(title.className).toContain('type-card-title-sm');
    expect(screen.getByRole('radiogroup', { name: 'Валюта товаров' })).toBeTruthy();
    expect(screen.getByText('Цены каталога').className).toContain('type-caption-sm');
    expect(screen.getByText('1 ₽ = 5,94 ₸').className).toContain('type-rate');
  });

  it('иконка coins в иконбоксе 38 скрыта от скринридера', () => {
    const { container } = renderCard();
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.parentElement?.className).toContain('size-38');
    expect(svg?.parentElement?.className).toContain('bg-iconbox');
  });

  it('выбор валюты уходит в onValueChange', () => {
    const onValueChange = vi.fn();
    renderCard({ onValueChange });
    fireEvent.click(screen.getByRole('radio', { name: 'KZT' }));
    expect(onValueChange).toHaveBeenCalledWith('KZT');
  });

  it('disabled выключает сегменты; ref и className — на корень', () => {
    const ref = createRef<HTMLElement>();
    renderCard({ disabled: true, className: 'mt-14', ref, 'aria-label': 'Валюта' });
    const card = screen.getByLabelText('Валюта');
    expect(ref.current).toBe(card);
    expect(card.className).toContain('mt-14');
    expect(card.className).toContain('bg-surface-tint');
    expect((screen.getByRole('radio', { name: 'RUB' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
