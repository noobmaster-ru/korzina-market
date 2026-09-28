// Истории HotBadge: каждый бейдж, который виден на эталонах целиком, — история со сверкой.
// Бейдж лежит на фото, поэтому под ним — вырезка фото из эталона «пилюля ± 8 px»
// (visual/fixtures-manifest/primitives-badges.ts), из которой пилюля эталона стёрта (заливка по
// соседям): край пилюли эталона находит пару только у края нашего бейджа. Контроль — история со
// скрытым бейджем даёт FAIL (9300: p95 22 px, в допуске 15 %). Геометрию, кроме сверки,
// проверили `measure row/col` по кадру:
// - ободок кадра совпал с эталоном слева, справа и сверху на всех восьми; снизу у пилюль
//   высотой 25,67 (9318 первый ряд, 9321) кадр короче на 0,33 (высота бейджа 25,33, как на
//   9300 и втором ряду 9318);
// - пламя и «Hot» на 9300: 31–40,33 × 402–414 и 46,67–70 × 403,33–412,67 (эталон — 31–40,33 ×
//   402–414,33 и 46,33–70 × 403,33–412,67); на 9326 — 58,67–66,67 и 71–90,33 (эталон 71–90,67).
// Остаток: ободок эталона не ровный — слева #F9C497, справа #FEDD96, снизу #FEE4A5, у
// `recipe-hot` — сплошной #FDD096 (разница ≤ 12 уровней, в вердикт цвет не входит).
// Не сверяются: 9318 — пятый Hot под нав-баром и индикатором Home; 9317 — Hot под нав-баром;
// 9326 — третий Hot карусели обрезан краем карусели.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { HotBadge, type HotBadgeSize } from './HotBadge.tsx';

const meta = {
  title: 'Misc/HotBadge',
  component: HotBadge,
  args: { size: 'md', children: 'Hot' },
  argTypes: { size: { control: 'inline-radio', options: ['md', 'sm'] } },
} satisfies Meta<typeof HotBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Запас вырезки фото вокруг пилюли (фикстура — пилюля ± 8). */
const CROP = 8;

/** Размер пилюли для рамки вырезки: как `HOT` / `HOT_SM` в манифесте фикстур. */
const PILL = {
  md: { width: 62.67, height: 25.67 },
  sm: { width: 50.67, height: 21 },
} as const satisfies Record<HotBadgeSize, { width: number; height: number }>;

/** Координата на сетке device px (1/3 CSS px). */
const grid = (v: number) => Math.round(v * 3) / 3;

/** Вырезка фото из эталона под бейджем: бейдж — в (8; 8) от угла вырезки. */
function OnPhoto({
  fixture,
  size,
  children,
}: {
  fixture: string;
  size: HotBadgeSize;
  children: ReactNode;
}) {
  return (
    <div
      className="relative"
      style={{
        width: grid(PILL[size].width + 2 * CROP),
        height: grid(PILL[size].height + 2 * CROP),
        background: `url(/fixtures/${fixture}.png) 0 0 / 100% 100% no-repeat`,
      }}
    >
      <div className="absolute top-8 left-8 flex">{children}</div>
    </div>
  );
}

/**
 * Бейдж с левым верхним углом (x; y) на эталоне `ref`. Область — пилюля ± 4 px
 * (внутри вырезки ± 8). Тег `visual` пишется в самой истории: индексатор Storybook читает
 * теги статически и не видит их внутри spread.
 */
function hotStory(
  ref: string,
  fixture: string,
  x: number,
  y: number,
  size: HotBadgeSize = 'md',
): Story {
  const { width, height } = PILL[size];
  return {
    args: { size },
    render: (args) => (
      <OnPhoto fixture={fixture} size={size}>
        <HotBadge {...args} />
      </OnPhoto>
    ),
    parameters: {
      visual: {
        ref,
        place: { x: grid(x - CROP), y: grid(y - CROP) },
        region: { x: x - 4, y: y - 4, width: width + 8, height: height + 8 },
      } satisfies VisualParams,
    },
  };
}

/** Сетка «Блузки и рубашки» [9300], 3-я карточка: 18,33–81 × 396–421,33. */
export const Grid9300: Story = {
  name: 'md, сетка (9300)',
  tags: ['visual'],
  ...hotStory('9300', 'hot-9300-3', 18.33, 396),
};

/** «Акции» [9318]: 18,33–81 × 89–114,67. */
export const Promo9318a: Story = {
  name: 'md, «Акции» 1 (9318)',
  tags: ['visual'],
  ...hotStory('9318', 'hot-9318-1', 18.33, 89),
};

/** «Акции» [9318]: 208,33–271 × 89–114,67. */
export const Promo9318b: Story = {
  name: 'md, «Акции» 2 (9318)',
  tags: ['visual'],
  ...hotStory('9318', 'hot-9318-2', 208.33, 89),
};

/** «Акции» [9318], второй ряд (на 1 px ниже, чем у 9300): 18,33–81 × 397–422,33. */
export const Promo9318c: Story = {
  name: 'md, «Акции» 3 (9318)',
  tags: ['visual'],
  ...hotStory('9318', 'hot-9318-3', 18.33, 397),
};

export const Promo9318d: Story = {
  name: 'md, «Акции» 4 (9318)',
  tags: ['visual'],
  ...hotStory('9318', 'hot-9318-4', 208.33, 397),
};

/** Избранное [9321], 2-я карточка: 208,33–271 × 160,67–186,33. */
export const Favorites9321: Story = {
  name: 'md, избранное (9321)',
  tags: ['visual'],
  ...hotStory('9321', 'hot-9321-2', 208.33, 160.67),
};

/** Карусель «Горячих предложений» [9326], 1-я карточка: 48,67–99,33 × 452,33–473,33. */
export const Carousel9326a: Story = {
  name: 'sm, карусель 1 (9326)',
  tags: ['visual'],
  ...hotStory('9326', 'hot-9326-1', 48.67, 452.33, 'sm'),
};

/** 2-я карточка карусели [9326]: 184,33–235 × 452,33–473,33. */
export const Carousel9326b: Story = {
  name: 'sm, карусель 2 (9326)',
  tags: ['visual'],
  ...hotStory('9326', 'hot-9326-2', 184.33, 452.33, 'sm'),
};

/** Оба размера рядом, без сверки. */
export const Sizes: Story = {
  name: 'Размеры',
  render: (args) => (
    <div className="flex items-center gap-12">
      <HotBadge {...args} size="md" />
      <HotBadge {...args} size="sm" />
    </div>
  ),
  parameters: { visual: { place: { x: 16, y: 16 } } satisfies VisualParams },
};
