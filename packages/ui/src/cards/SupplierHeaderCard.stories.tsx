// Истории SupplierHeaderCard (§12.7): шапка страницы поставщика [9317] — со сверкой; без описания
// и без аватара — без тега (скриншотов нет).
//
// Остаток (p95 0,47): глифы описания начинаются на 0,33 правее эталона (34 против 33,67),
// max ≈6 px — одиночные точки фото портрета у рамки. Тень и низ фона — подбор по профилю 9317
// (color p99 4, max 7 уровней): в тени у нас на 3–4 уровня синее.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SupplierHeaderCard, SupplierHeaderCardSkeleton } from './SupplierHeaderCard.tsx';

const meta = {
  title: 'Cards/SupplierHeaderCard',
  component: SupplierHeaderCard,
  args: {
    name: 'К Б 2А-34 Женская одежда ISMAT',
    description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
    avatarSrc: '/fixtures/supplier-avatar-portrait.png',
    backLabel: 'Назад',
  },
} satisfies Meta<typeof SupplierHeaderCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Страница поставщика [9317]: карточка 16–374 × 21,67–239. Область — карточка ± 6 (снизу до
 * 245: ниже с 250,67 — карточка действий SupplierActionsCard).
 */
export const Default9317: Story = {
  name: 'Шапка поставщика (9317)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9317',
      place: { x: 16, y: 21.67, width: 358 },
      region: { x: 10, y: 15.67, width: 370, height: 245 - 15.67 },
    } satisfies VisualParams,
  },
};

/**
 * Без описания [9462]: MARELLA, портрет шире (фото 54,67 × 67,33). Карточка 21,67–197 — на 42
 * короче 9317: зазор 13,77 под аватаром остаётся, снизу 31,67. Область — карточка ± 6.
 */
export const NoDescription9462: Story = {
  name: 'Без описания (9462)',
  tags: ['visual'],
  args: {
    name: 'MARELLA КБ 2Г-11 САДОВОД',
    description: undefined,
    avatarSrc: '/fixtures/supplier-avatar-9462.png',
    avatarAspectRatio: 54.67 / 67.33,
  },
  parameters: {
    visual: {
      ref: '9462',
      place: { x: 16, y: 21.67, width: 358 },
      region: { x: 10, y: 15.67, width: 370, height: 203 - 15.67 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Без аватара: плейсхолдер `store` в портрете (как в списке, 9316). */
export const NoAvatar: Story = {
  name: 'Без аватара',
  args: { avatarSrc: null, name: '1001 мелочей. Посуда', description: undefined },
  parameters: { visual: { place: { x: 16, y: 21.67, width: 358 } } satisfies VisualParams },
};

/**
 * [уточнить] Широкий логотип: ширина портрета — по пропорциям фото (§5.4), здесь 1:1 —
 * квадратный логотип MAZARINI (9314) в портрете 70×70; имя сжимается.
 */
export const WideAvatar: Story = {
  name: 'Квадратный аватар',
  args: {
    avatarSrc: '/fixtures/supplier-avatar-9314-2.png',
    avatarAspectRatio: 1,
    name: 'MAZARINI К/Б 2А-34',
    description: undefined,
  },
  parameters: { visual: { place: { x: 16, y: 21.67, width: 358 } } satisfies VisualParams },
};

/** [уточнить] Загрузка (§12.7): скриншота нет — скелетоны на боксах портрета, имени и описания. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <SupplierHeaderCardSkeleton backLabel="Назад" />,
  parameters: { visual: { place: { x: 16, y: 21.67, width: 358 } } satisfies VisualParams },
};
