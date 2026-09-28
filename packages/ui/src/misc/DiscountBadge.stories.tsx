// Истории DiscountBadge: четыре бейджа «Акций» [9318] со сверкой. Бейдж лежит на фото, под ним —
// вырезка фото из эталона «пилюля ± 8 px» (visual/fixtures-manifest/primitives-badges.ts), из
// которой пилюля эталона стёрта (заливка по соседям): со скрытым бейджем история даёт FAIL
// («-60%»: p95 15,7 px, в допуске 36 %). Геометрию, кроме сверки,
// проверили `measure row/col` по кадру:
// правый край ободка — в пределах 0,33 от эталона на всех четырёх (эталон 78,67 / 269 /
// 77,67 / 269,33), левый край и ширина текста — точно (29,67 / 219,67 / 29,67 / 219,67).
// Во втором ряду пилюля эталона ниже на 0,33 (24,67), а текст в ней выше: в кадре цифры
// на 0,5 ниже, чем на эталоне.
// Знак — дефис: у эталона он на 0,67 длиннее и толще (3,33×2,33 против 2,67×2) — как и цифры,
// глифы iOS чуть жирнее; ширина «-33%» при этом та же (38).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { DiscountBadge } from './DiscountBadge.tsx';

const meta = {
  title: 'Misc/DiscountBadge',
  component: DiscountBadge,
  args: { percent: 33 },
  argTypes: {
    percent: { control: 'number' },
    tone: { control: 'inline-radio', options: [undefined, 'lime', 'red'] },
  },
} satisfies Meta<typeof DiscountBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Запас вырезки фото вокруг пилюли (фикстура — пилюля ± 8). */
const CROP = 8;
/** Рамка вырезки — как `DISCOUNT` в манифесте фикстур (61 × 25 + запас). */
const PILL = { width: 61, height: 25 };

/** Координата на сетке device px (1/3 CSS px). */
const grid = (v: number) => Math.round(v * 3) / 3;

/** Вырезка фото из эталона под бейджем: бейдж — в (8; 8) от угла вырезки. */
function OnPhoto({ fixture, children }: { fixture: string; children: ReactNode }) {
  return (
    <div
      className="relative"
      style={{
        width: grid(PILL.width + 2 * CROP),
        height: grid(PILL.height + 2 * CROP),
        background: `url(/fixtures/${fixture}.png) 0 0 / 100% 100% no-repeat`,
      }}
    >
      <div className="absolute top-8 left-8 flex">{children}</div>
    </div>
  );
}

/**
 * Бейдж с левым верхним углом (x; y) на 9318. Область — пилюля ± 4 px. Тег `visual` пишется
 * в самой истории: индексатор Storybook читает теги статически и не видит их внутри spread.
 */
function discountStory(fixture: string, percent: number, x: number, y: number): Story {
  return {
    args: { percent },
    render: (args) => (
      <OnPhoto fixture={fixture}>
        <DiscountBadge {...args} />
      </OnPhoto>
    ),
    parameters: {
      visual: {
        ref: '9318',
        place: { x: grid(x - CROP), y: grid(y - CROP) },
        region: { x: x - 4, y: y - 4, width: PILL.width + 8, height: PILL.height + 8 },
      } satisfies VisualParams,
    },
  };
}

/** «-33%», lime [9318]: 18,33–78,67 × 266,67–291,67. */
export const Lime9318: Story = {
  name: 'lime «-33%» (9318)',
  tags: ['visual'],
  ...discountStory('discount-9318-1', 33, 18.33, 266.67),
};

/** «-60%», red [9318]: 208,33–269 × 266,67–291,67. */
export const Red60_9318: Story = {
  name: 'red «-60%» (9318)',
  tags: ['visual'],
  ...discountStory('discount-9318-2', 60, 208.33, 266.67),
};

/** «-87%», red [9318], второй ряд: 18,33–77,67 × 574,67–599,33. */
export const Red87_9318: Story = {
  name: 'red «-87%» (9318)',
  tags: ['visual'],
  ...discountStory('discount-9318-3', 87, 18.33, 574.67),
};

/** «-80%», red [9318]: 208,33–269 × 574,67–599,33. */
export const Red80_9318: Story = {
  name: 'red «-80%» (9318)',
  tags: ['visual'],
  ...discountStory('discount-9318-4', 80, 208.33, 574.67),
};

/**
 * Цвет по порогу (`discountRedThreshold` = 50%, [уточнить]): 49% — lime, 50% — red. Явный
 * `tone` перекрывает порог. Без сверки: таких скидок на скриншотах нет.
 */
export const Threshold: Story = {
  name: 'Порог цвета',
  render: (args) => (
    <div className="flex items-center gap-8">
      <DiscountBadge {...args} percent={49} />
      <DiscountBadge {...args} percent={50} />
      <DiscountBadge {...args} percent={5} />
      <DiscountBadge {...args} percent={70} tone="lime" />
    </div>
  ),
  parameters: { visual: { place: { x: 16, y: 16 } } satisfies VisualParams },
};
