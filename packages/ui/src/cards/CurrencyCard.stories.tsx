// Истории CurrencyCard: выбран RUB [9296] — со сверкой; KZT, недоступна и загрузка курса —
// без тега `visual` (скриншотов нет).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import type { SegmentedOption } from '../controls/SegmentedControl.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { CurrencyCard } from './CurrencyCard.tsx';

type Currency = 'RUB' | 'KZT';

const OPTIONS = [
  { value: 'RUB', label: 'RUB', symbol: '₽' },
  { value: 'KZT', label: 'KZT', symbol: '₸' },
] as const satisfies readonly [SegmentedOption<Currency>, SegmentedOption<Currency>];

const meta = {
  title: 'Cards/CurrencyCard',
  component: CurrencyCard<Currency>,
  args: {
    title: 'Валюта товаров',
    caption: 'Цены каталога',
    rate: '1 ₽ = 5,94 ₸',
    options: OPTIONS,
    value: 'RUB',
  },
  argTypes: {
    options: { control: false },
    value: { control: 'inline-radio', options: ['RUB', 'KZT'] },
  },
} satisfies Meta<typeof CurrencyCard<Currency>>;

export default meta;
type Story = StoryObj<typeof meta>;

const PLACE = { x: 16, y: 204, width: 358 };

/**
 * Карточка [9296]: 16–374 × 204–297. Область — карточка с тенью: сверху до 199 (выше, до 190, —
 * ProfileCard), снизу до 309 (SettingsList — с 317).
 *
 * Остаток (p95 0,67): глифы на iOS жирнее; max 35 — ≈60 точек «только на эталоне» на нижней
 * белой рамке (296–297) у x 250–280: перепад заливка → белое → тень там у порога Собеля, в кадре
 * NMS оставляет другой край пары. Цвет: заливка и иконбокс в пределах ±2, тень в зазоре
 * до SettingsList — ±5 (фон страницы на эталоне темнее).
 */
export const Rub9296: Story = {
  name: 'RUB (9296)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9296',
      place: PLACE,
      region: { x: 10, y: 199, width: 370, height: 110 },
    } satisfies VisualParams,
  },
};

/** Выбран KZT (скриншота нет): ползунок во втором сегменте, курс тот же. */
export const Kzt: Story = {
  name: 'KZT',
  args: { value: 'KZT' },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** Переключение валюты по клику и стрелкам. */
export const Interactive: Story = {
  name: 'Интерактивная',
  render: function Render(args) {
    const [value, setValue] = useState<Currency>('RUB');
    return <CurrencyCard {...args} value={value} onValueChange={setValue} />;
  },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Недоступна (скриншота нет, §12.7): сегменты `icon-muted`. */
export const Disabled: Story = {
  name: 'Недоступна',
  args: { disabled: true },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/**
 * [уточнить] Курс ещё не загружен (§12.7 loading): скелетон на месте строки курса
 * (ширина — как у «1 ₽ = 5,94 ₸», 63×8).
 */
export const RateLoading: Story = {
  name: 'Загрузка курса',
  args: { rate: <Skeleton className="h-8 w-63 rounded-pill" /> },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};
