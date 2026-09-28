// Истории экрана «Профиль» (этап 3.7) [9296]: шаблон в ScreenStory (+ BottomNav, таб «Профиль»),
// сверка всего кадра. Тексты — TEXTS.md «Профиль», данные и фото — ./story-data.tsx (фото —
// фикстура эталона, как в истории ProfileCard). Состояния без эталона — без тега `visual`.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Skeleton } from '../../misc/Skeleton.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { ProfileScreen } from './ProfileScreen.tsx';
import {
  CURRENCY_OPTIONS,
  type Currency,
  PROFILE_TEXTS,
  RATE_9296,
  USER_9296,
} from './story-data.tsx';

const meta = {
  title: 'Screens/Profile',
  component: ProfileScreen<Currency>,
  args: {
    overline: PROFILE_TEXTS.overline,
    title: PROFILE_TEXTS.title,
    profile: {
      name: USER_9296.name,
      avatarSrc: USER_9296.avatarSrc,
      platformLabel: PROFILE_TEXTS.platform,
      username: USER_9296.username,
    },
    currency: {
      title: PROFILE_TEXTS.currency.title,
      caption: PROFILE_TEXTS.currency.caption,
      rate: RATE_9296,
      options: CURRENCY_OPTIONS,
      value: 'RUB',
    },
    settings: PROFILE_TEXTS.settings,
    faq: PROFILE_TEXTS.faq,
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'profile', favoritesCount: 0 }}>
      <ProfileScreen<Currency> {...args} />
    </ScreenStory>
  ),
} satisfies Meta<typeof ProfileScreen<Currency>>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Профиль [9296]: шапка (cap 26 и 49), ProfileCard 96–190, CurrencyCard 204–297, SettingsList
 * 317–463, бейдж нав-бара 0. Ниже карточек — пустой фон страницы.
 */
export const Profile9296: Story = {
  name: 'Профиль (9296)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9296') },
};

/** Выбран KZT (скриншота нет): ползунок во втором сегменте. */
export const Kzt: Story = {
  name: 'KZT',
  args: { currency: { ...meta.args.currency, value: 'KZT' } },
};

/** Нет фото в Telegram (скриншота нет): заглушка ProfileCard [уточнить]. */
export const NoPhoto: Story = {
  name: 'Без фото',
  args: { profile: { ...meta.args.profile, avatarSrc: undefined } },
};

/**
 * Данных старта ещё нет (§12.7 loading): скелетоны карточки пользователя и строки курса,
 * переключатель недоступен. [уточнить] Скриншота нет.
 */
export const Loading: Story = {
  name: 'Загрузка',
  args: {
    profile: { loading: true },
    currency: {
      ...meta.args.currency,
      rate: <Skeleton className="h-8 w-63 rounded-pill" />,
      disabled: true,
    },
  },
};

/**
 * Курс ещё ни разу не получен (§8.5): переключатель недоступен, вместо курса — заглушка
 * приложения (TEXTS.md). [уточнить] Скриншота нет.
 */
export const RateUnavailable: Story = {
  name: 'Курса нет',
  args: {
    currency: { ...meta.args.currency, rate: 'Курс тенге пока недоступен', disabled: true },
  },
};
