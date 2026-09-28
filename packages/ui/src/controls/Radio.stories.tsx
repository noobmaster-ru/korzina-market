// Истории Radio (§12.7): три кружка шторки сортировки [9320] — со сверкой. Кружок визуальный
// (aria-hidden), состояния нажатия и disabled у него нет: их даёт строка RadioRow.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { Radio } from './Radio.tsx';

const meta = {
  title: 'Controls/Radio',
  component: Radio,
  args: { checked: false },
} satisfies Meta<typeof Radio>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Шторка сортировки [9320] у кружков (x 342): #F5F6F6 на 380, #F0EEF0 на 490, #EDEFF1 на 545,
 * #EAEBEF на 610, #E8EBEE на 626, #E5E8EC на 690 — сквозь шторку просвечивает размытый экран
 * «Акций». Шторку рисует BottomSheet, здесь — её замер.
 */
const SHEET_FRAME = {
  background:
    'linear-gradient(180deg, #F5F6F6 380px, #F0EEF0 490px, #EDEFF1 545px, #EAEBEF 610px, #E8EBEE 626px, #E5E8EC 690px)',
} satisfies FrameParams;

/** Кружок 349–371 по x (§12.5: Ø22 в 19 от правого края), верх — `y`. Область — ± 5. */
function radioVisual(y: number): VisualParams {
  return {
    ref: '9320',
    place: { x: 349, y },
    region: { x: 344, y: y - 5, width: 32, height: 32 },
  };
}

/** «Дешевле» [9320]: кружок 499–521, кольцо 2 `radio-off`. */
export const Cheaper9320: Story = {
  name: 'Выключен, «Дешевле» (9320)',
  tags: ['visual'],
  parameters: { frame: SHEET_FRAME, visual: radioVisual(499) },
};

/** «Дороже» [9320]: кружок 557–579. */
export const Pricier9320: Story = {
  name: 'Выключен, «Дороже» (9320)',
  tags: ['visual'],
  parameters: { frame: SHEET_FRAME, visual: radioVisual(557) },
};

/** «Новинки» [9320]: кружок 615–637, кольцо 7 `radio-on`, центр Ø8 — фон шторки. */
export const Newest9320: Story = {
  name: 'Включён, «Новинки» (9320)',
  tags: ['visual'],
  args: { checked: true },
  parameters: { frame: SHEET_FRAME, visual: radioVisual(615) },
};
