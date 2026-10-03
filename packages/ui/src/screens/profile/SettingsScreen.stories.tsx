// Истории экрана «Настройки» (этапы 5.6, 6.2) [9305, 9327, 9440, 9444] и шторок отмены поверх
// него [9441, 9443]: шаблон в ScreenStory (+ BottomNav, таб «Профиль» — как на эталонах), сверка
// всего кадра. Тексты — TEXTS.md «Настройки», бренд и цена — как на скриншотах («Подписка
// BAZA», «590 ₽»); в приложении — «Корзина» и тариф. Состояния без эталона (§8.1: триал,
// `past_due`, Stars, загрузка, ошибка) — без тега `visual` [ждём скрин].
import type { Meta, StoryObj } from '@storybook/react-vite';
import { REF_BRAND } from '../../_fixtures/reference.ts';
import { ConfirmSheet } from '../../sheets/ConfirmSheet.tsx';
import { SuccessSheet } from '../../sheets/SuccessSheet.tsx';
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

/** Оплачено, автопродление включено, осталось 25 дней [9440]. */
const PAID_9440: SettingsSubscription = {
  ...PAID,
  rows: [
    { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
    { icon: 'clock', label: 'Осталось', value: '25 дней' },
    { icon: 'renew', label: 'Автопродление', value: 'Включено' },
    { icon: 'renew', label: 'Следующее списание', value: '26 октября 2026, 590 ₽' },
  ],
};

/** После отмены автопродления [9444]: «Доступ активен» на месте цены, плашка вместо кнопки. */
const AFTER_CANCEL: SettingsSubscription = {
  caption: CAPTION,
  status: { text: 'Оплачен', variant: 'success' },
  headline: 'Доступ активен',
  rows: [
    { icon: 'calendar', label: 'Доступ активен до', value: '26 октября 2026' },
    { icon: 'clock', label: 'Осталось', value: '25 дней' },
    { icon: 'renew', label: 'Автопродление', value: 'Выключено' },
    { icon: 'renew', label: 'Следующее списание', value: 'Не запланировано' },
  ],
  plaque: 'Доступ сохранится до 26 октября 2026. Новых списаний не будет.',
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

/** 9440: то же, что 9305, — осталось 25 дней (кадр перед отменой подписки). */
export const Paid9440: Story = {
  name: 'Оплачено (9440)',
  tags: ['visual'],
  args: { subscription: PAID_9440 },
  render: (args) => (
    <ScreenStory nav={{ active: 'profile', favoritesCount: 4 }}>
      <SettingsScreen {...args} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9440') },
};

/**
 * 9444, после отмены автопродления: «Доступ активен» стилем цены в две строки (шаг 31), строки
 * до 398, плашка 416–470,33, карточка до 492,67, NoteCard с 506,67 (координаты эталона,
 * прокрутка 10).
 */
export const AfterCancel9444: Story = {
  name: 'После отмены (9444)',
  tags: ['visual'],
  args: { subscription: AFTER_CANCEL },
  render: (args) => (
    <ScreenStory nav={{ active: 'profile', favoritesCount: 4 }}>
      <SettingsScreen {...args} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9444') },
};

/**
 * 9441: «Отменить подписку» → шторка «⚠️ Уверены, что хотите уйти?» поверх экрана 9440 (сама
 * шторка — история Sheets/ConfirmSheet). Экран под размытой подложкой у эталона прокручен на 10,
 * а наш 9440 короче кадра — прокрутить нечего: шапка под размытием ниже на 10, метрика этого не
 * видит (границ под blur 8 почти нет).
 */
export const Leave9441: Story = {
  name: 'Шторка «Уверены, что хотите уйти?» (9441)',
  tags: ['visual'],
  args: { subscription: PAID_9440 },
  render: (args) => (
    <ScreenStory
      nav={{ active: 'profile', favoritesCount: 4 }}
      sheet={
        <ConfirmSheet
          open
          title="⚠️ Уверены, что хотите уйти?"
          description="Отменяя подписку, вы возвращаетесь к рознице и снова начинаете переплачивать в 5–10 раз за те же самые товары, которые сейчас доступны вам по закупочным ценам поставщиков."
          keepLabel="👉 ОСТАВИТЬ ДОСТУП"
          confirmLabel="Всё равно отменить"
        />
      }
    >
      <SettingsScreen {...args} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9441') },
};

/**
 * 9443: после «Всё равно отменить» — шторка «Автопродление отключено» поверх экрана 9444
 * (сама шторка — история Sheets/SuccessSheet).
 */
export const Done9443: Story = {
  name: 'Шторка «Автопродление отключено» (9443)',
  tags: ['visual'],
  args: { subscription: AFTER_CANCEL },
  render: (args) => (
    <ScreenStory
      nav={{ active: 'profile', favoritesCount: 4 }}
      sheet={
        <SuccessSheet
          open
          title="Автопродление отключено"
          description={`Доступ к ${REF_BRAND} сохранится до 26 октября 2026. Новых списаний не будет.`}
          doneLabel="Готово"
        />
      }
    >
      <SettingsScreen {...args} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9443') },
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
