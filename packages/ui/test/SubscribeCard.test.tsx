// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_CARD } from '../src/cards/InfoCard.tsx';
import { SubscribeCard } from '../src/cards/SubscribeCard.tsx';

afterEach(cleanup);

const TITLE = 'Вы находитесь в пробной версии приложения {BRAND}';

describe('SubscribeCard', () => {
  it('заголовок, текст и кнопка CTA из пропсов; нажатие вызывает onSubscribe', () => {
    const onSubscribe = vi.fn();
    render(
      <SubscribeCard title={TITLE} action="Оформить подписку" onSubscribe={onSubscribe}>
        Чтобы получить доступ…
      </SubscribeCard>,
    );
    expect(screen.getByRole('heading', { level: 2, name: TITLE })).toBeTruthy();
    expect(screen.getByText('Чтобы получить доступ…')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Оформить подписку' });
    expect(button.dataset.variant).toBe('cta');
    fireEvent.click(button);
    expect(onSubscribe).toHaveBeenCalledOnce();
  });

  it('оболочка — общая с InfoCard, цвета — токены subscribe-*', () => {
    render(
      <SubscribeCard title={TITLE} action="Оформить подписку" data-testid="card">
        Текст
      </SubscribeCard>,
    );
    expect(screen.getByTestId('card').className).toContain(NOTICE_CARD);
    expect(screen.getByRole('heading').className).toContain('text-subscribe-title');
    expect(screen.getByText('Текст').className).toContain('text-subscribe-text');
  });

  it('ref как проп и className пробрасываются на корень', () => {
    const ref = createRef<HTMLElement>();
    render(
      <SubscribeCard
        title={TITLE}
        action="Оформить подписку"
        ref={ref}
        className="mt-14"
        data-testid="card"
      >
        Текст
      </SubscribeCard>,
    );
    const card = screen.getByTestId('card');
    expect(ref.current).toBe(card);
    expect(card.className).toContain('mt-14');
  });
});
