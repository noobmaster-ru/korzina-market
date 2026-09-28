// Истории ProfileCard и ProfileHeading: экран «Профиль» [9296] — со сверкой; без фото, длинное
// имя, без username и загрузка — без тега `visual` (скриншотов нет).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { ProfileCard, ProfileHeading } from './ProfileCard.tsx';

const meta = {
  title: 'Cards/ProfileCard',
  component: ProfileCard,
  args: {
    name: 'Kirill Kozlov',
    avatarSrc: '/fixtures/profile-avatar-9296.webp',
    platformLabel: 'Telegram',
    username: '@noobmaster_rus',
  },
} satisfies Meta<typeof ProfileCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const PLACE = { x: 16, y: 96, width: 358 };

/**
 * Карточка [9296]: 16–374 × 96–190. Область — карточка с тенью до 200 (ниже, с 204, —
 * CurrencyCard).
 *
 * Остаток (p95 0,47 / 0,67): глифы на iOS жирнее (штрих шире на ≈0,5–0,7 px); на нижней
 * белой рамке у x 290–320 край «только в кадре» — перепад белое → заливка у порога Собеля;
 * фото — фикстура из эталона, его границы совпадают. Цвет: тень под карточкой на эталоне
 * темнее на 6–8 уровней в зазоре до CurrencyCard (там же темнее и фон страницы), свечение
 * под фото — в пределах ±5.
 */
export const Card9296: Story = {
  name: 'Карточка (9296)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9296',
      place: PLACE,
      region: { x: 10, y: 90, width: 370, height: 110 },
    } satisfies VisualParams,
  },
};

/**
 * Надзаголовок и заголовок экрана [9296], §12.5: cap 26 и 49, x 18. Область — оба текста
 * с запасом 5 px.
 *
 * Остаток (p95 1,00): «Профиль» на iOS заметно жирнее (штамб «П» 7 px против 6 у 32/900
 * в Chrome) и на 0,67 выше — края штрихов расходятся на 0,5–1 px с обеих сторон.
 */
export const Heading9296: Story = {
  name: 'Шапка «Профиль» (9296)',
  tags: ['visual'],
  render: () => <ProfileHeading overline="Личный кабинет" title="Профиль" />,
  parameters: {
    visual: {
      ref: '9296',
      place: { x: 18, y: 26 },
      region: { x: 12, y: 19, width: 164, height: 65 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Нет фото в Telegram — скриншота нет: статичная заглушка `placeholder`. */
export const NoPhoto: Story = {
  name: 'Без фото',
  args: { avatarSrc: undefined },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Длинное имя и ник: имя режется «…» (§12.3 `title-xl`), ник — внутри чипа. */
export const LongName: Story = {
  name: 'Длинное имя',
  args: {
    name: 'Константин Константинопольский',
    username: '@very_long_username_for_profile',
  },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Нет username в Telegram — остаётся только чип платформы. */
export const NoUsername: Story = {
  name: 'Без username',
  args: { username: undefined },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/**
 * [уточнить] Загрузка (§12.7 loading, скриншота нет): `loading` — та же карточка, скелетоны
 * на боксах фото (60, r 20), строки имени (cap-height `title-xl`) и чипов (h 26).
 */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <ProfileCard loading />,
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};
