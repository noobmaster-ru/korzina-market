import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SettingsScreen,
  type SettingsSubscription,
} from '../src/screens/profile/SettingsScreen.tsx';

afterEach(cleanup);

const NOTE =
  'Отмена отключает будущие автоматические списания. Текущий статус доступа при этом не изменяется.';
const base = { title: 'Настройки', backLabel: 'Назад', note: NOTE };

const paid = (onCancel?: () => void): SettingsSubscription => ({
  caption: 'Подписка Корзина',
  status: { text: 'Оплачен', variant: 'success' },
  price: '499 ₽',
  period: '/мес',
  rows: [
    { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
    { icon: 'clock', label: 'Осталось', value: '29 дней' },
    { icon: 'renew', label: 'Автопродление', value: 'Включено' },
    { icon: 'renew', label: 'Следующее списание', value: '26 октября 2026, 499 ₽' },
  ],
  action: { label: 'Отменить подписку', ...(onCancel === undefined ? {} : { onClick: onCancel }) },
});

describe('SettingsScreen', () => {
  it('оплачено [9305]: шапка C, карточка со строками, «Отменить подписку» — наружу, заметка', () => {
    const onBack = vi.fn();
    const onCancel = vi.fn();
    render(<SettingsScreen {...base} onBack={onBack} subscription={paid(onCancel)} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Настройки' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(screen.getByText('Оплачен')).toBeTruthy();
    // Строки — пары «подпись — значение» списка описаний.
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(terms).toEqual(['Доступ активен до', 'Осталось', 'Автопродление', 'Следующее списание']);
    expect(values).toEqual(['26 октября 2026', '29 дней', 'Включено', '26 октября 2026, 499 ₽']);
    fireEvent.click(screen.getByRole('button', { name: 'Отменить подписку' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it('нет доступа [9327]: заголовок-состояние, абзац, плашка вместо кнопки', () => {
    render(
      <SettingsScreen
        {...base}
        subscription={{
          caption: 'Подписка Корзина',
          status: { text: 'Неактивен', variant: 'neutral' },
          title: 'Нет активного доступа',
          description: 'Текущий доступ к каталогу неактивен.',
          rows: [{ icon: 'renew', label: 'Автопродление', value: 'Выключено' }],
          plaque: 'Автопродление выключено. Текущий доступ не изменится.',
        }}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Нет активного доступа' })).toBeTruthy();
    expect(screen.getByText('Текущий доступ к каталогу неактивен.')).toBeTruthy();
    expect(screen.getByText('Автопродление выключено. Текущий доступ не изменится.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Отменить подписку' })).toBeNull();
  });

  it('загрузка: чип, цена и значения — скелетоны, карточка занята; кнопка недоступна', () => {
    const { container } = render(
      <SettingsScreen
        {...base}
        busy
        subscription={{
          caption: 'Подписка Корзина',
          rows: [{ icon: 'calendar', label: 'Доступ активен до' }],
          action: { label: 'Отменить подписку', disabled: true },
        }}
      />,
    );
    const card = container.querySelector('section');
    expect(card?.getAttribute('aria-busy')).toBe('true');
    expect(within(card as HTMLElement).getAllByRole('definition')[0]?.textContent).toBe('');
    expect(
      (screen.getByRole('button', { name: 'Отменить подписку' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('ошибка — текст вместо карточки и заметки', () => {
    render(<SettingsScreen {...base} stateText="Не удалось загрузить." />);
    expect(screen.getByText('Не удалось загрузить.')).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
