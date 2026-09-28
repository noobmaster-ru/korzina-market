import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TAB_SCREEN_ATTR } from '../src/screens/_layout/TabScreen.tsx';
import { ProfileScreen } from '../src/screens/profile/ProfileScreen.tsx';

afterEach(cleanup);

type Currency = 'RUB' | 'KZT';

const options = [
  { value: 'RUB', label: 'RUB', symbol: '₽' },
  { value: 'KZT', label: 'KZT', symbol: '₸' },
] as const;

const base = {
  overline: 'Личный кабинет',
  title: 'Профиль',
  profile: {
    name: 'Kirill Kozlov',
    platformLabel: 'Telegram',
    username: '@noobmaster_rus',
  },
  currency: {
    title: 'Валюта товаров',
    caption: 'Цены каталога',
    rate: '1 ₽ = 5,94 ₸',
    options,
    value: 'RUB' as Currency,
  },
  settings: { title: 'Настройки', subtitle: 'Подписка и управление доступом' },
  faq: { title: 'FAQ', subtitle: 'Ответы на частые вопросы' },
};

describe('ProfileScreen', () => {
  it('шапка, карточка пользователя, валюта и строки [9296]; колбэки — наружу', () => {
    const onCurrency = vi.fn();
    const onSettings = vi.fn();
    const onFaq = vi.fn();
    const ref = createRef<HTMLDivElement>();
    render(
      <ProfileScreen<Currency>
        ref={ref}
        {...base}
        currency={{ ...base.currency, onValueChange: onCurrency }}
        settings={{ ...base.settings, onClick: onSettings }}
        faq={{ ...base.faq, onClick: onFaq }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Профиль' })).toBeTruthy();
    expect(screen.getByText('Личный кабинет')).toBeTruthy();
    expect(screen.getByText('Kirill Kozlov')).toBeTruthy();
    expect(screen.getByText('@noobmaster_rus')).toBeTruthy();
    expect(screen.getByText('1 ₽ = 5,94 ₸')).toBeTruthy();

    const group = screen.getByRole('radiogroup', { name: 'Валюта товаров' });
    expect(screen.getByRole('radio', { name: /RUB/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /KZT/ }));
    expect(onCurrency).toHaveBeenCalledWith('KZT');
    expect(group).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Настройки/ }));
    fireEvent.click(screen.getByRole('button', { name: /FAQ/ }));
    expect(onSettings).toHaveBeenCalledOnce();
    expect(onFaq).toHaveBeenCalledOnce();
    expect(ref.current?.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
  });

  it('загрузка: карточка пользователя занята, переключатель недоступен', () => {
    render(
      <ProfileScreen<Currency>
        {...base}
        profile={{ loading: true }}
        currency={{ ...base.currency, disabled: true }}
      />,
    );
    expect(document.querySelector('section[aria-busy="true"]')).not.toBeNull();
    for (const radio of screen.getAllByRole('radio')) {
      expect((radio as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
