// Истории InfoPlaque: плашка «Автопродление выключено…» в SubscriptionCard без доступа [9327] —
// со сверкой; короткий текст — без тега `visual`. Фон кадра — SubscriptionCard в своих координатах.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { InfoPlaque } from './InfoPlaque.tsx';

const meta = {
  title: 'Misc/InfoPlaque',
  component: InfoPlaque,
  args: { children: 'Автопродление выключено. Текущий доступ не изменится.' },
} satisfies Meta<typeof InfoPlaque>;

export default meta;
type Story = StoryObj<typeof meta>;

/** SubscriptionCard [9327] 16–374 × 84–531, фон `gradient-subscription-card` (§12.1). */
const CARD_FRAME = {
  background:
    'var(--gradient-subscription-card) 16px 84px / 358px 447px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

/**
 * Плашка [9327]: 35–355 × 454–512 (320×58, §12.5). Область — с запасом 5 px.
 *
 * Остаток (p95 0,67): «изменится.» на iOS шире на ≈1 px (при совпавших остальных словах),
 * углы r 15 совпали в пределах допуска.
 */
export const AutoRenewOff9327: Story = {
  name: 'Автопродление выключено (9327)',
  tags: ['visual'],
  parameters: {
    frame: CARD_FRAME,
    visual: {
      ref: '9327',
      place: { x: 35, y: 454, width: 320 },
      region: { x: 30, y: 449, width: 330, height: 68 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Текст в одну строку (скриншота нет): плашка ниже, поля те же. */
export const ShortText: Story = {
  name: 'Короткий текст',
  args: { children: 'Текущий доступ не изменится.' },
  parameters: {
    frame: CARD_FRAME,
    visual: { place: { x: 35, y: 454, width: 320 } } satisfies VisualParams,
  },
};
