// Истории Chip: оба чипа ProfileCard на 9296 и обрезка длинного текста (скриншота нет).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { Chip } from './Chip.tsx';

const meta = {
  title: 'Misc/Chip',
  component: Chip,
  args: { variant: 'tg', children: 'Telegram' },
  argTypes: { variant: { control: 'inline-radio', options: ['tg', 'neutral'] } },
} satisfies Meta<typeof Chip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Фон ProfileCard у чипов (`gradient-surface-tint`), замер 9296 (203; 160) — #F5FAFE. */
const PROFILE_FRAME = { background: '#F5FAFE' } satisfies FrameParams;

/** Чип платформы [9296]: 107–199,33 × 146,67–172,67; область — с запасом 4 px. */
export const Telegram9296: Story = {
  name: 'Telegram (9296)',
  tags: ['visual'],
  parameters: {
    frame: PROFILE_FRAME,
    visual: {
      ref: '9296',
      place: { x: 107, y: 146.67 },
      region: { x: 103, y: 142.67, width: 100.33, height: 34 },
    } satisfies VisualParams,
  },
};

/** @username [9296]: 206,33–332,67 × 146,67–172,67. */
export const Username9296: Story = {
  name: '@username (9296)',
  tags: ['visual'],
  args: { variant: 'neutral', children: '@noobmaster_rus' },
  parameters: {
    frame: PROFILE_FRAME,
    visual: {
      ref: '9296',
      place: { x: 206.33, y: 146.67 },
      region: { x: 202.33, y: 142.67, width: 134.34, height: 34 },
    } satisfies VisualParams,
  },
};

/**
 * [уточнить] Обрезка «…» (§12.3 `micro`: 1 строка + …): на скриншоте ник помещается. Чип
 * сжимается по ширине родителя (здесь 120), текст режется.
 */
export const Truncated: Story = {
  name: 'Длинный ник, обрезка',
  args: { variant: 'neutral', children: '@very_long_username_that_does_not_fit' },
  render: (args) => (
    <div className="flex w-120">
      <Chip {...args} />
    </div>
  ),
  parameters: {
    frame: PROFILE_FRAME,
    visual: { place: { x: 107, y: 146.67 } } satisfies VisualParams,
  },
};
