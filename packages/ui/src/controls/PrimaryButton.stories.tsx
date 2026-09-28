// Истории PrimaryButton (§12.7): «Фильтры» [9314] и «Оформить подписку» [9326] — со сверкой;
// нажатие и disabled — без тега `visual` (скриншотов нет). Фон кадра — карточка, в которой
// кнопка стоит на эталоне (градиент карточки в её координатах), чтобы свечение и рамка
// ложились на тот же фон.
//
// Остаточные расхождения: «Фильтры» — p95 0,33, иконка эталона на 0,33 ниже нашей; «Оформить
// подписку» — p95 0,33, max ≈1 px на скруглении углов (радиус 17,5 — подбор по профилю угла).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { PrimaryButton } from './PrimaryButton.tsx';

const meta = {
  title: 'Controls/PrimaryButton',
  component: PrimaryButton,
  args: { children: 'Оформить подписку', variant: 'cta' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['filter', 'cta'] },
  },
} satisfies Meta<typeof PrimaryButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** FilterCard [9314] 10–380 × 72,67–188,67, фон `gradient-filter-card` (§12.5). */
const FILTER_CARD_FRAME = {
  background:
    'var(--gradient-filter-card) 10px 72.67px / 370px 116px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

/** SubscribeCard [9326] 10–380 × 148–374, фон `gradient-notice` (§12.5). */
const SUBSCRIBE_CARD_FRAME = {
  background: 'var(--gradient-notice) 10px 148px / 370px 226px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

/**
 * «Фильтры» [9314]: рамка 238,33–365 × 106,67–154,67 (§12.5: «125×48 справа, 15 от края» —
 * по замеру 126,67 и 15 от правого края карточки 380). Область — кнопка с запасом 5 px.
 */
export const Filter9314: Story = {
  name: 'Фильтры (9314)',
  tags: ['visual'],
  args: { variant: 'filter', children: 'Фильтры' },
  parameters: {
    frame: FILTER_CARD_FRAME,
    visual: {
      ref: '9314',
      place: { x: 238.33, y: 106.67 },
      region: { x: 233.33, y: 101.67, width: 136.67, height: 58 },
    } satisfies VisualParams,
  },
};

/**
 * «Оформить подписку» [9326]: рамка 25,67–229 × 309,67–356,67 (203,33×47; в §12.5 — 203×44).
 * Область — кнопка с запасом 5 px.
 */
export const Cta9326: Story = {
  name: 'Оформить подписку (9326)',
  tags: ['visual'],
  parameters: {
    frame: SUBSCRIBE_CARD_FRAME,
    visual: {
      ref: '9326',
      place: { x: 25.67, y: 309.67 },
      region: { x: 20.67, y: 304.67, width: 213.33, height: 57 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Скриншота нет (§12.7): кнопка бледнеет, нажатие отключено. */
export const FilterDisabled: Story = {
  name: 'Фильтры, недоступна',
  args: { variant: 'filter', children: 'Фильтры', disabled: true },
  parameters: { frame: FILTER_CARD_FRAME, visual: { place: { x: 238.33, y: 106.67 } } },
};

/** [уточнить] Скриншота нет (§12.7). */
export const CtaDisabled: Story = {
  name: 'Оформить подписку, недоступна',
  args: { disabled: true },
  parameters: { frame: SUBSCRIBE_CARD_FRAME, visual: { place: { x: 25.67, y: 309.67 } } },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const FilterPressed: Story = {
  name: 'Фильтры, нажата',
  args: { variant: 'filter', children: 'Фильтры', className: 'scale-97 brightness-96' },
  parameters: { frame: FILTER_CARD_FRAME, visual: { place: { x: 238.33, y: 106.67 } } },
};

/** Нажатие (§12.7). */
export const CtaPressed: Story = {
  name: 'Оформить подписку, нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { frame: SUBSCRIBE_CARD_FRAME, visual: { place: { x: 25.67, y: 309.67 } } },
};

/**
 * «Применить» внизу шторки «Категории» (вариант sheet): скриншота нет [уточнить] — геометрия
 * и рецепт «Фильтров» без иконки. Ширина — колонка сетки чипов 171,5.
 */
export const Sheet: Story = {
  name: 'В шторке: «Применить»',
  args: { children: 'Применить', variant: 'sheet', className: 'w-[171.5px]' },
  parameters: { visual: { place: { x: 199.67, y: 650 } } satisfies VisualParams },
};
