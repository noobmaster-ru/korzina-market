// Истории StatusChip: «Оплачен» [9305] и «Неактивен» [9327] в правом верхнем углу
// SubscriptionCard (правый край чипа — 355, в 19 от края карточки 374).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { StatusChip } from './StatusChip.tsx';

const meta = {
  title: 'Misc/StatusChip',
  component: StatusChip,
  args: { variant: 'success', children: 'Оплачен' },
  argTypes: { variant: { control: 'inline-radio', options: ['success', 'neutral'] } },
} satisfies Meta<typeof StatusChip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Фон SubscriptionCard у чипа (`gradient-subscription-card`), замер 9305 (360; 117) — #F9FBFE. */
const CARD_FRAME = { background: '#F9FBFE' } satisfies FrameParams;

/** «Оплачен» [9305]: 282–355 × 103–132 (73×29, §12.6); область — с запасом 4 px. */
export const Paid9305: Story = {
  name: 'Оплачен (9305)',
  tags: ['visual'],
  parameters: {
    frame: CARD_FRAME,
    visual: {
      ref: '9305',
      place: { x: 282, y: 103 },
      region: { x: 278, y: 99, width: 81, height: 37 },
    } satisfies VisualParams,
  },
};

/** «Неактивен» [9327]: 268,67–355 × 103–132 (86,33×29; в §12.5 — 86×29). */
export const Inactive9327: Story = {
  name: 'Неактивен (9327)',
  tags: ['visual'],
  args: { variant: 'neutral', children: 'Неактивен' },
  parameters: {
    frame: CARD_FRAME,
    visual: {
      ref: '9327',
      place: { x: 268.67, y: 103 },
      region: { x: 264.67, y: 99, width: 94.33, height: 37 },
    } satisfies VisualParams,
  },
};
