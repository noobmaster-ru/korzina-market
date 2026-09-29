// Истории PaywallSheet (§12.7) [решение 11]. Скриншота шторки у конкурента нет, поэтому все
// истории без тега `visual`: сверять не с чем. Размеры и токены — реальные (компоненты
// BottomSheet, PrimaryButton cta, TextField, Checkbox, NoteCard). Тексты — плейсхолдеры
// [уточнить]: заголовок, подписи кнопок, форма и заметка нужны от заказчика (TEXTS.md «Тексты,
// которых нет у конкурента»). Цена — из тарифа (CLAUDE.md: 499 ₽/мес, 299 ⭐).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { type CheckoutData, type PaymentMethod, PaywallSheet } from './PaywallSheet.tsx';

const FORM = {
  emailLabel: 'Email для чека',
  emailPlaceholder: 'Email для чека',
  offer: {
    text: 'Принимаю условия',
    linkText: 'публичной оферты',
    href: 'https://example.com/offer',
    after:
      ' и соглашаюсь на ежемесячное автоматическое списание оплаты подписки по условиям автоплатежей',
  },
  privacy: {
    text: 'Даю согласие на',
    linkText: 'обработку персональных данных',
    href: 'https://example.com/privacy',
  },
};

const meta = {
  title: 'Sheets/PaywallSheet',
  component: PaywallSheet,
  args: {
    defaultOpen: true,
    title: 'Подписка ТЕМА',
    price: '499 ₽',
    period: '/мес',
    methods: { card: true, stars: true },
    cardLabel: 'Оплата РФ картой',
    starsLabel: '299 ⭐',
    checkoutForm: FORM,
    note: 'Подписка продлевается автоматически каждый месяц. Отменить автопродление можно в «Настройках» [уточнить текст].',
    noteLink: { text: 'Условия подписки — в публичной оферте', href: 'https://example.com/offer' },
    onPay: () => {},
    onCheckoutSubmit: () => {},
  },
} satisfies Meta<typeof PaywallSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** По умолчанию: нет данных для чека — форма email и согласий под кнопками. */
export const Default: Story = { name: 'По умолчанию, с формой' };

/** Данные для чека уже есть — формы нет, кнопка карты сразу вызывает `onPay('card')`. */
export const WithoutForm: Story = {
  name: 'Без формы',
  args: { checkoutForm: undefined },
};

/** Ошибка email (формат или ответ API) [уточнить текст и вид]. */
export const EmailError: Story = {
  name: 'Ошибка email',
  args: {
    checkoutForm: {
      ...FORM,
      defaultEmail: 'ivan@',
      emailError: 'Проверьте email [уточнить текст]',
    },
  },
};

/** Отправка: идёт запрос по карте — кнопка disabled + aria-busy, остальное недоступно. */
export const Pending: Story = {
  name: 'Отправка',
  args: {
    pending: 'card',
    checkoutForm: { ...FORM, defaultEmail: 'ivan@example.com' },
  },
};

/** Флаг Stars выключен (§8.2) — только карта. */
export const CardOnly: Story = {
  name: 'Без Stars',
  args: { methods: { card: true, stars: false } },
};

/** Флаг ЮKassa в Mini App выключен (§8.2) — только Stars, формы нет (она нужна только карте). */
export const StarsOnly: Story = {
  name: 'Без карты',
  args: { methods: { card: false, stars: true } },
};

/** Полный цикл: галочки, email, отправка → «отправка» до ответа (имитация). */
export const Interactive: Story = {
  name: 'Интерактив',
  render: (args) => {
    const [pending, setPending] = useState<PaymentMethod | undefined>();
    const [error, setError] = useState<string | undefined>();
    const start = (method: PaymentMethod) => {
      setPending(method);
      setTimeout(() => setPending(undefined), 1500);
    };
    return (
      <PaywallSheet
        {...args}
        pending={pending}
        checkoutForm={{ ...FORM, emailError: error }}
        onPay={start}
        onCheckoutSubmit={(data: CheckoutData) => {
          // Демонстрационная проверка — в приложении её делает форма и API.
          if (!/^\S+@\S+\.\S+$/.test(data.email)) {
            setError('Проверьте email [уточнить текст]');
            return;
          }
          setError(undefined);
          start('card');
        }}
      />
    );
  },
};
