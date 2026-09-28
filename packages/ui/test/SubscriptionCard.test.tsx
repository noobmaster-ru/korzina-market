// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen, within } from '@testing-library/react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InfoRow, SubscriptionCard } from '../src/cards/SubscriptionCard.tsx';
import { SecondaryButton } from '../src/controls/SecondaryButton.tsx';
import { InfoPlaque } from '../src/misc/InfoPlaque.tsx';
import { StateDesc, StateTitle } from '../src/misc/StateText.tsx';
import { StatusChip } from '../src/misc/StatusChip.tsx';

afterEach(cleanup);

describe('SubscriptionCard', () => {
  it('есть доступ: надзаголовок, цена с периодом, чип, строки и кнопка', () => {
    render(
      <SubscriptionCard
        caption="Подписка {BRAND}"
        status={<StatusChip variant="success">Оплачен</StatusChip>}
        price="499 ₽"
        period="/мес"
        footer={<SecondaryButton>Отменить подписку</SecondaryButton>}
      >
        <InfoRow icon={CalendarDays} label="Доступ активен до" value="26 октября 2026" />
        <InfoRow icon={RefreshCw} label="Автопродление" value="Включено" />
      </SubscriptionCard>,
    );
    expect(screen.getByText('Подписка {BRAND}')).toBeTruthy();
    const price = screen.getByText(/499 ₽/);
    expect(price.className).toContain('type-price-lg');
    expect(within(price).getByText('/мес').className).toContain('text-text-per-period');
    expect(screen.getByText('Оплачен').dataset.variant).toBe('success');
    expect(screen.getByRole('button', { name: 'Отменить подписку' })).toBeTruthy();
    // Строки — пары термин / значение.
    const terms = screen.getAllByRole('term');
    expect(terms.map((t) => t.textContent)).toEqual(['Доступ активен до', 'Автопродление']);
    const values = screen.getAllByRole('definition');
    expect(values.map((d) => d.textContent)).toEqual(['26 октября 2026', 'Включено']);
  });

  it('нет доступа: заголовок-состояние и абзац вместо цены, плашка вместо кнопки', () => {
    render(
      <SubscriptionCard
        caption="Подписка {BRAND}"
        status={<StatusChip variant="neutral">Неактивен</StatusChip>}
        title={<StateTitle>Нет активного доступа</StateTitle>}
        description={<StateDesc>Текущий доступ к каталогу неактивен.</StateDesc>}
        footer={<InfoPlaque>Автопродление выключено. Текущий доступ не изменится.</InfoPlaque>}
      >
        <InfoRow icon={RefreshCw} label="Следующее списание" value="Не запланировано" />
      </SubscriptionCard>,
    );
    expect(screen.getByRole('heading', { name: 'Нет активного доступа' })).toBeTruthy();
    const desc = screen.getByText('Текущий доступ к каталогу неактивен.');
    // Абзац — между разделителями: сверху свой, снизу — у первой строки.
    expect(desc.parentElement?.className).toContain('border-t');
    expect(screen.getByText(/Автопродление выключено/).className).toContain('bg-info-plaque');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('/мес')).toBeNull();
  });

  it('InfoRow: иконка скрыта, разделитель сверху, min 51 (строка 50 + 1)', () => {
    render(
      <dl>
        <InfoRow icon={CalendarDays} label="Осталось" value="29 дней" data-testid="row" />
      </dl>,
    );
    const row = screen.getByTestId('row');
    expect(row.className).toContain('border-t');
    expect(row.className).toContain('border-divider-settings');
    expect(row.className).toContain('min-h-51');
    expect(row.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('definition').className).toContain('text-right');
    // Модель содержимого `<dl>` (WHATWG): в `<div>` строки — только dt и dd, иконка — внутри dt.
    expect(Array.from(row.children, (child) => child.tagName)).toEqual(['DT', 'DD']);
    expect(screen.getByRole('term').querySelector('svg')).toBe(row.querySelector('svg'));
    expect(screen.getByRole('term').textContent).toBe('Осталось');
  });

  it('ref и className — на корень, карточка на токенах', () => {
    const ref = createRef<HTMLElement>();
    render(
      <SubscriptionCard
        caption="Подписка"
        status={null}
        ref={ref}
        className="mx-16"
        aria-label="Подписка"
      >
        {null}
      </SubscriptionCard>,
    );
    const card = screen.getByLabelText('Подписка');
    expect(ref.current).toBe(card);
    for (const cls of ['mx-16', 'rounded-26', 'bg-subscription-card', 'shadow-card', 'p-18']) {
      expect(card.className).toContain(cls);
    }
  });
});
