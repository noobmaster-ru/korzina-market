// Истории SegmentedControl: выбран RUB [9296] — со сверкой; выбран KZT, недоступен и нажатие —
// без тега `visual` (скриншотов нет). Фон кадра — CurrencyCard в своих координатах.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { SegmentedControl, type SegmentedOption } from './SegmentedControl.tsx';

type Currency = 'RUB' | 'KZT';

const OPTIONS = [
  { value: 'RUB', label: 'RUB', symbol: '₽' },
  { value: 'KZT', label: 'KZT', symbol: '₸' },
] as const satisfies readonly [SegmentedOption<Currency>, SegmentedOption<Currency>];

const meta = {
  title: 'Controls/SegmentedControl',
  component: SegmentedControl<Currency>,
  args: { options: OPTIONS, value: 'RUB', 'aria-label': 'Валюта товаров' },
  argTypes: {
    options: { control: false },
    value: { control: 'inline-radio', options: ['RUB', 'KZT'] },
  },
} satisfies Meta<typeof SegmentedControl<Currency>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** CurrencyCard [9296] 16–374 × 204–297, фон `gradient-surface-tint` (§12.1). */
const CURRENCY_CARD_FRAME = {
  background:
    'var(--gradient-surface-tint) 16px 204px / 358px 93px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

const PLACE = { x: 227, y: 217 };

/**
 * Выбран RUB [9296]: трек 227–360 × 217–261. Область — трек с запасом 5 px (тень ползунка
 * внутри трека).
 *
 * Остаток (p95 0,33): одиночные точки на глифах «₽» и «R» (штрихи на iOS жирнее).
 */
export const Rub9296: Story = {
  name: 'RUB (9296)',
  tags: ['visual'],
  parameters: {
    frame: CURRENCY_CARD_FRAME,
    visual: {
      ref: '9296',
      place: PLACE,
      region: { x: 222, y: 212, width: 143, height: 54 },
    } satisfies VisualParams,
  },
};

/** Выбран KZT: ползунок переезжает во второй сегмент (скриншота нет, те же токены). */
export const Kzt: Story = {
  name: 'KZT',
  args: { value: 'KZT' },
  parameters: { frame: CURRENCY_CARD_FRAME, visual: { place: PLACE } satisfies VisualParams },
};

/** Переключение по клику и стрелкам: ползунок едет 120 мс (без анимации при reduced motion). */
export const Interactive: Story = {
  name: 'Интерактивный',
  render: function Render(args) {
    const [value, setValue] = useState<Currency>('RUB');
    return <SegmentedControl {...args} value={value} onValueChange={setValue} />;
  },
  parameters: { frame: CURRENCY_CARD_FRAME, visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Скриншота нет (§12.7): подписи `icon-muted`, выбор не меняется. */
export const Disabled: Story = {
  name: 'Недоступен',
  args: { disabled: true },
  parameters: { frame: CURRENCY_CARD_FRAME, visual: { place: PLACE } satisfies VisualParams },
};

/** Нажатие на KZT (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажат KZT',
  args: { className: '[&>button:last-child]:scale-97 [&>button:last-child]:brightness-96' },
  parameters: { frame: CURRENCY_CARD_FRAME, visual: { place: PLACE } satisfies VisualParams },
};
