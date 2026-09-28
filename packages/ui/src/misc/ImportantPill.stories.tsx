// Истории ImportantPill: плашка «ВАЖНО!» в InfoCard главной [9294].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { ImportantPill } from './ImportantPill.tsx';

const meta = {
  title: 'Misc/ImportantPill',
  component: ImportantPill,
  args: { children: 'ВАЖНО!' },
} satisfies Meta<typeof ImportantPill>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Фон InfoCard у плашки (`gradient-notice`), замер 9294 слева и справа от неё: (283; 176)
 * #FEF3AE, (367; 176) #FEF0A3; по вертикали перепад 1–2 уровня.
 */
const NOTICE_FRAME = {
  background: 'linear-gradient(90deg, #FEF3AE 282px, #FEF0A3 368px)',
} satisfies FrameParams;

/**
 * «ВАЖНО!» [9294]: 286,33–364,33 × 164,33–187,33 — в 16,33 от верха и 15,67 от правого края
 * InfoCard (148–351 × 10–380). Область — с запасом 4 px; заголовок карточки кончается левее.
 */
export const Important9294: Story = {
  name: 'ВАЖНО! (9294)',
  tags: ['visual'],
  parameters: {
    frame: NOTICE_FRAME,
    visual: {
      ref: '9294',
      place: { x: 286.33, y: 164.33 },
      region: { x: 282.33, y: 160.33, width: 86, height: 31 },
    } satisfies VisualParams,
  },
};
