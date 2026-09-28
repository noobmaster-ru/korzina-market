// Истории OldPrice: старые цены первого ряда «Акций» [9318]. Во втором ряду строка цены уходит
// под нав-бар (верх бара 628,67) — без сверки.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { OldPrice } from './OldPrice.tsx';

const meta = {
  title: 'Misc/OldPrice',
  component: OldPrice,
  args: { children: '1 500 ₽' },
} satisfies Meta<typeof OldPrice>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Фон под строкой цены: страница с тенью фото сверху — замер 9318 по x 160: 306 #DFE3EA,
 * 314 #E3E7EE, 322 #E5EBF1, 334 #ECF0F5 (по горизонтали перепад ≤ 2 уровней).
 */
const PRICE_ROW_FRAME = {
  background: 'linear-gradient(180deg, #DFE3EA 306px, #E3E7EE 314px, #E5EAF0 322px, #ECF0F5 334px)',
} satisfies FrameParams;

/**
 * «1 500 ₽» [9318], 1-я карточка: глифы 88,67–151,33 × 314,67–327,67, базовая линия 327,5,
 * зачёркивание 321–323. Цена «999 ₽» кончается на 80,8 — в область не входит.
 * Кадр (`measure`): охват 88,67–151,33 × 314,33–327,67 — как у эталона; цвет глифа #7F868F
 * (эталон #7E868F), линии #898F99 (#878F98). Остаток: линия Chrome на 0,33 выше (320,67–322,67)
 * — положение зачёркивания задаёт шрифт.
 */
export const Old9318a: Story = {
  name: '«1 500 ₽» (9318)',
  tags: ['visual'],
  parameters: {
    frame: PRICE_ROW_FRAME,
    visual: {
      ref: '9318',
      place: { x: 88.67, y: 310 },
      region: { x: 84.67, y: 309.67, width: 71, height: 22.33 },
    } satisfies VisualParams,
  },
};

/** «2 000 ₽» [9318], 2-я карточка: глифы 276,33–341,67. */
export const Old9318b: Story = {
  name: '«2 000 ₽» (9318)',
  tags: ['visual'],
  args: { children: '2 000 ₽' },
  parameters: {
    frame: PRICE_ROW_FRAME,
    visual: {
      ref: '9318',
      place: { x: 276.33, y: 310 },
      region: { x: 272.33, y: 309.67, width: 73.67, height: 22.33 },
    } satisfies VisualParams,
  },
};
