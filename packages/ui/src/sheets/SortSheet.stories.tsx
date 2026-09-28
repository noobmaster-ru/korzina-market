// Истории SortSheet (§12.7): шторка сортировки [9320] — со сверкой (выбраны «Новинки»); выбор
// по нажатию, нажатая строка и фокус с клавиатуры — без тега (скриншотов нет).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { RadioRow, type SortOption, SortSheet, type SortValue } from './SortSheet.tsx';

/** Пункты и значения — TEXTS.md «Акции и сортировка», §6.2 `sort`. */
const OPTIONS: SortOption[] = [
  { value: 'price_asc', label: 'Дешевле' },
  { value: 'price_desc', label: 'Дороже' },
  { value: 'new', label: 'Новинки' },
];

const meta = {
  title: 'Sheets/SortSheet',
  component: SortSheet,
  args: {
    defaultOpen: true,
    title: 'Какие товары показать сначала',
    options: OPTIONS,
    value: 'new',
    onValueChange: () => {},
  },
} satisfies Meta<typeof SortSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Шторка сортировки [9320]: верх 373,33, ручка 392,33–397,33, cap заголовка 421,33, строки
 * 481,33–654,33 с разделителями 538,33 / 596,33 / 654,33. Шторка стоит от низа вьюпорта 719
 * (кадр — 718,67), поэтому у нас она ниже эталона на 0,33.
 *
 * Область — шторка с 367,33 до 662: ниже углы экрана устройства (чёрные с y ≈668) и индикатор
 * Home. Над шторкой — подложка поверх размытого экрана «Акций» (маска: экрана в истории нет,
 * подложка лежит на фоне кадра). Сквозь шторку эталона видны пятна экрана под ней (розовые
 * справа, ±2 уровня) — цвет, но у 1-го разделителя они решают, проходит ли граница порог
 * (маска с замером). Разделители 2 и 3 (шторка темнее книзу, перепад 7) не видны метрике ни
 * у эталона, ни у нас.
 */
export const Newest9320: Story = {
  name: 'Новинки (9320)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9320',
      region: { x: 0, y: 367.33, width: 390, height: 662 - 367.33 },
      masks: [
        {
          x: 0,
          y: 367.33,
          width: 390,
          height: 3,
          reason:
            'Подложка над шторкой: на эталоне под ней размытый экран «Акций», в истории — фон кадра',
        },
        {
          x: 17,
          y: 536.33,
          width: 356,
          height: 5,
          reason:
            'Разделитель 1 (538,33, #E3E5EA): перепад к шторке 9 уровней — на пороге Собеля. На ' +
            'эталоне сквозь полупрозрачную шторку видны пятна размытого экрана (шторка у ' +
            'разделителя #EAEBED…#EEEFF2 при ровной #ECEEEF у нас), и граница пропадает кусками. ' +
            'Место разделителей сверено замером: 538,33 / 596,33 / 654,33, у нас +0,33 (вьюпорт 719)',
        },
      ],
    } satisfies VisualParams,
  },
};

/** Выбор по нажатию: строка — радио, стрелки двигают выбор (WAI-ARIA radiogroup). */
export const Interactive: Story = {
  name: 'Выбор',
  render: (args) => {
    const [value, setValue] = useState<SortValue>('price_asc');
    return <SortSheet {...args} value={value} onValueChange={setValue} />;
  },
};

/** Строка RadioRow отдельно — как на 9320: 19–371, на фоне шторки. */
const ROW_PLACE = { place: { x: 19, y: 481.33, width: 352 } } satisfies VisualParams;
const SHEET_FRAME = { background: 'var(--gradient-sheet)' };

/**
 * [уточнить] Нажатая строка (§12.7 pressed): на скриншоте не видно — строка во всю ширину, поэтому
 * без scale, только затемнение `pressable` (brightness .96). В статике — тот же класс, что у
 * `:active`.
 */
export const RowPressed: Story = {
  name: 'Строка, нажата',
  render: () => (
    <RadioRow label="Дешевле" checked={false} onSelect={() => {}} className="brightness-96" />
  ),
  parameters: { visual: ROW_PLACE, frame: SHEET_FRAME },
};

/**
 * [уточнить] Фокус с клавиатуры: рамка `accent` 2 px по строке (у строки — `:focus-visible`
 * скрытого радио). В статике `:focus-visible` не включить, поэтому рамка задана классом.
 */
export const RowFocus: Story = {
  name: 'Строка, фокус',
  render: () => (
    <RadioRow label="Новинки" checked onSelect={() => {}} className="outline-2 outline-accent" />
  ),
  parameters: { visual: ROW_PLACE, frame: SHEET_FRAME },
};
