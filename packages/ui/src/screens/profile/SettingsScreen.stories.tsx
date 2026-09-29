// Истории экрана «Настройки» (этап 5.6) [9305, 9327]: шаблон в ScreenStory (+ BottomNav, таб
// «Профиль», бейдж 0 — как на эталонах), сверка всего кадра. Тексты — TEXTS.md «Настройки»,
// бренд и цена — как на скриншотах («Подписка BAZA», «590 ₽»); в приложении — «ТЕМА» и тариф.
// Состояния без эталона (§8.1: триал, без автопродления, `past_due`, Stars, загрузка, ошибка) —
// без тега `visual` [ждём скрин].
import type { Meta, StoryObj } from '@storybook/react-vite';
import { REF_BRAND } from '../../_fixtures/reference.ts';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { SettingsScreen, type SettingsSubscription } from './SettingsScreen.tsx';

const NOTE =
  'Отмена отключает будущие автоматические списания. Текущий статус доступа при этом не изменяется.';
const PLAQUE = 'Автопродление выключено. Текущий доступ не изменится.';
const CAPTION = `Подписка ${REF_BRAND}`;

/** Оплачено, автопродление включено [9305]. */
const PAID: SettingsSubscription = {
  caption: CAPTION,
  status: { text: 'Оплачен', variant: 'success' },
  price: '590 ₽',
  period: '/мес',
  rows: [
    { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
    { icon: 'clock', label: 'Осталось', value: '29 дней' },
    { icon: 'renew', label: 'Автопродление', value: 'Включено' },
    { icon: 'renew', label: 'Следующее списание', value: '26 октября 2026, 590 ₽' },
  ],
  action: { label: 'Отменить подписку' },
};

/** Нет доступа [9327]. */
const NO_ACCESS: SettingsSubscription = {
  caption: CAPTION,
  status: { text: 'Неактивен', variant: 'neutral' },
  title: 'Нет активного доступа',
  description:
    'Текущий доступ к каталогу неактивен. Это не скрывает управление будущими автоматическими списаниями.',
  rows: [
    { icon: 'calendar', label: 'Оплаченный период до', value: 'Нет активного периода' },
    { icon: 'renew', label: 'Автопродление', value: 'Выключено' },
    { icon: 'renew', label: 'Следующее списание', value: 'Не запланировано' },
  ],
  plaque: PLAQUE,
};

const meta = {
  title: 'Screens/Settings',
  component: SettingsScreen,
  args: {
    title: 'Настройки',
    backLabel: 'Назад',
    note: NOTE,
    subscription: PAID,
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'profile', favoritesCount: 0 }}>
      <SettingsScreen {...args} />
    </ScreenStory>
  ),
} satisfies Meta<typeof SettingsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * 9305: шапка C, карточка 16–374 × 84–460 с кнопкой «Отменить подписку», NoteCard 18–372 ×
 * 474–551. Остатки компонентных историй (глифы на iOS жирнее, края белых рамок карточки у
 * порога Собеля) — см. SubscriptionCard и NoteCard.
 */
export const Paid9305: Story = {
  name: 'Оплачено (9305)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9305') },
};

/** 9327: заголовок-состояние, абзац, плашка вместо кнопки; карточка до 531, NoteCard с 545. */
export const NoAccess9327: Story = {
  name: 'Нет доступа (9327)',
  tags: ['visual'],
  args: { subscription: NO_ACCESS },
  parameters: { visual: screenVisual('9327') },
};

/** [ждём скрин] Оплачено, автопродление выключено (§8.1): «Не запланировано», плашка. */
export const PaidNoRenew: Story = {
  name: 'Оплачено, автопродление выключено',
  args: {
    subscription: {
      ...PAID,
      rows: [
        { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
        { icon: 'clock', label: 'Осталось', value: '29 дней' },
        { icon: 'renew', label: 'Автопродление', value: 'Выключено' },
        { icon: 'renew', label: 'Следующее списание', value: 'Не запланировано' },
      ],
      action: undefined,
      plaque: PLAQUE,
    },
  },
};

/** [ждём скрин] Бесплатный месяц (§8.1): чип и тариф, без строки списания, плашка. */
export const Trial: Story = {
  name: 'Бесплатный месяц',
  args: {
    subscription: {
      ...PAID,
      status: { text: 'Бесплатный месяц', variant: 'success' },
      rows: [
        { icon: 'calendar', label: 'Доступ активен до', value: '29 октября 2026' },
        { icon: 'clock', label: 'Осталось', value: '30 дней' },
        { icon: 'renew', label: 'Автопродление', value: 'Выключено' },
      ],
      action: undefined,
      plaque: PLAQUE,
    },
  },
};

/** [ждём скрин] `past_due`: списание не прошло, следующая попытка — в «Следующем списании». */
export const PastDue: Story = {
  name: 'Списание не прошло',
  args: {
    subscription: {
      ...PAID,
      status: { text: 'Ждёт оплаты', variant: 'neutral' },
      rows: [
        { icon: 'calendar', label: 'Доступ активен до', value: '1 ноября 2026' },
        { icon: 'clock', label: 'Осталось', value: '5 дней' },
        { icon: 'renew', label: 'Автопродление', value: 'Включено' },
        { icon: 'renew', label: 'Следующее списание', value: '27 октября 2026, 590 ₽' },
      ],
    },
  },
};

/** [ждём скрин] Подписка звёздами: цена и списание в ⭐. */
export const Stars: Story = {
  name: 'Подписка звёздами',
  args: {
    subscription: {
      ...PAID,
      price: '299 ⭐',
      rows: [
        { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
        { icon: 'clock', label: 'Осталось', value: '29 дней' },
        { icon: 'renew', label: 'Автопродление', value: 'Включено' },
        { icon: 'renew', label: 'Следующее списание', value: '26 октября 2026, 299 ⭐' },
      ],
    },
  },
};

/** Загрузка: карточка со скелетонами на месте чипа, цены и значений. */
export const Loading: Story = {
  name: 'Загрузка',
  args: {
    busy: true,
    subscription: {
      caption: CAPTION,
      rows: [
        { icon: 'calendar', label: 'Доступ активен до' },
        { icon: 'clock', label: 'Осталось' },
      ],
      action: { label: 'Отменить подписку', disabled: true },
    },
  },
};

/** Статус не загрузился — текст вместо карточки (заглушка приложения). */
export const LoadError: Story = {
  name: 'Ошибка загрузки',
  args: {
    subscription: undefined,
    stateText: 'Не удалось загрузить. Проверьте подключение к интернету.',
  },
};
