// Истории BackPill (§12.7): «← Назад» [9317] — со сверкой; нажатие и disabled — без тега
// `visual`. Фон кадра — цвет SupplierHeaderCard вокруг пилюли (замер 9317: #FBFCFC…#FDFDFD).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { BackPill } from './BackPill.tsx';

const meta = {
  title: 'Navigation/BackPill',
  component: BackPill,
  args: { children: 'Назад' },
} satisfies Meta<typeof BackPill>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Карточка шапки поставщика [9317] вокруг пилюли: #FBFCFC слева и справа, #FDFDFD сверху. */
const HEADER_CARD_FRAME = { background: '#FCFCFD' } satisfies FrameParams;

const PLACE = { x: 32.67, y: 38.33 };

/**
 * «← Назад» [9317], §12.5: пилюля в (32,7; 38,3), замер — 32,67–138 × 38,33–76,33.
 * Область — пилюля с запасом 5 px.
 */
export const Back9317: Story = {
  name: 'Назад (9317)',
  tags: ['visual'],
  parameters: {
    frame: HEADER_CARD_FRAME,
    visual: {
      ref: '9317',
      place: PLACE,
      region: { x: 27.67, y: 33.33, width: 115.33, height: 48 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Скриншота нет (§12.7): текст и стрелка `icon-muted`, нажатие отключено. */
export const Disabled: Story = {
  name: 'Недоступна',
  args: { disabled: true },
  parameters: { frame: HEADER_CARD_FRAME, visual: { place: PLACE } },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { frame: HEADER_CARD_FRAME, visual: { place: PLACE } },
};
