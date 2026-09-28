// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InfoCard, NOTICE_CARD } from '../src/cards/InfoCard.tsx';

afterEach(cleanup);

const TITLE = '{BRAND} — это платформа доступа к поставщикам.';

describe('InfoCard', () => {
  it('заголовок — heading, плашка и абзац из пропсов', () => {
    render(
      <InfoCard title={TITLE} badge="ВАЖНО!">
        Все заказы, оплата и доставка происходят напрямую…
      </InfoCard>,
    );
    expect(screen.getByRole('heading', { level: 2, name: TITLE })).toBeTruthy();
    expect(screen.getByText('ВАЖНО!')).toBeTruthy();
    expect(screen.getByText('Все заказы, оплата и доставка происходят напрямую…').tagName).toBe(
      'P',
    );
  });

  it('оболочка жёлтых карточек: gradient-notice, r22, цвета заголовка и текста — токены', () => {
    render(
      <InfoCard title={TITLE} badge="ВАЖНО!" data-testid="card">
        Текст
      </InfoCard>,
    );
    const card = screen.getByTestId('card');
    expect(NOTICE_CARD).toContain('bg-notice');
    expect(NOTICE_CARD).toContain('rounded-22');
    expect(card.className).toContain(NOTICE_CARD);
    expect(screen.getByRole('heading').className).toContain('text-text-primary');
    expect(screen.getByText('Текст').className).toContain('text-text-body-notice');
    expect(card.className).not.toMatch(/(bg|text)-\[#/);
  });

  it('ref как проп, className и атрибуты пробрасываются на корень', () => {
    const ref = createRef<HTMLElement>();
    render(
      <InfoCard title={TITLE} badge="ВАЖНО!" ref={ref} className="mx-10" aria-label="Важно">
        Текст
      </InfoCard>,
    );
    const card = screen.getByRole('region', { name: 'Важно' });
    expect(ref.current).toBe(card);
    expect(card.className).toContain('mx-10');
  });
});
