// Истории PhotoDots: каждая пилюля точек, видимая на эталонах, — история со сверкой. Пилюля
// полупрозрачная, поэтому под ней — фото карточки или галереи из эталона
// (visual/fixtures.manifest.ts, visual/fixtures-manifest/product.ts) в той же рамке и на том же
// месте, что у ProductCard / ProductGallery. Пилюля эталона из фикстуры стёрта
// (`erasedFixtureUrl`: тело поделено на затемнение 0,95 — фактура фото сохраняется, рамка, блик
// и точки залиты), поэтому границы пилюли в кадре рисует только компонент. Контроль: та же
// история без PhotoDots (`[data-size]{display:none}`) — FAIL.
//
// Не сверяются: 9319 — пилюли под нав-баром и клавиатурой; ряды ниже на 9317 и 9321 — под
// нав-баром.
//
// Контроль и чувствительность (grid-9300-card-1, gallery-9301): без компонента — FAIL (в допуске
// 77–92 %); сдвиг на 3 px по вертикали или на 4 px по горизонтали — FAIL; на 3 px по горизонтали —
// проходит впритык (96 / 95,5 %): длинные горизонтальные края пилюли от такого сдвига не меняются.
//
// Остаточные расхождения (review.png и границы просмотрены): точки и рамка совпадают в пределах
// 0,33–0,67; «только эталон» — фактура фото в полосе стёртой рамки и под стёртыми точками (там
// заливка гладкая), у 9321 и 9317 — ещё мелкая фактура бетона и трикотажа внутри пилюли на
// пороге границ. Цвет: тело пилюли в среднем ±1–3 уровня (фото под пилюлей поделено на замер
// 0,95, наша пилюля затемняет на токен 0,93 — см. PhotoDots.tsx).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { erasedFixtureUrl } from '../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { cx } from '../lib/cx.ts';
import { PhotoDots, type PhotoDotsProps } from './PhotoDots.tsx';

const meta = {
  title: 'Cards/PhotoDots',
  component: PhotoDots,
  args: { count: 5, index: 0, size: 'sm' },
  argTypes: {
    size: { control: 'inline-radio', options: ['sm', 'xs', 'lg'] },
    count: { control: { type: 'number', min: 0, max: 10 } },
    index: { control: { type: 'number', min: 0, max: 9 } },
  },
} satisfies Meta<typeof PhotoDots>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Внутренняя область фото карточки 180 × 219,5 без рамки 1 px. */
const CARD_PHOTO = { width: 178, height: 217.5 };
/** Внутренняя область галереи 362 × 532 без рамки. */
const GALLERY_PHOTO = { width: 360, height: 530 };

/** Место точек — как у ProductCard (sm, xs) и ProductGallery (lg). */
const POSITION = {
  sm: 'right-8 bottom-8',
  xs: 'right-6 bottom-8',
  lg: 'bottom-10 left-1/2 -translate-x-1/2',
} as const;

/**
 * Фото из эталона без впечатанной пилюли и точки на месте ProductCard или ProductGallery.
 * Загрузчик стирает оверлеи до рендера — декоратор кадра ждёт уже готовую картинку.
 */
function onPhoto(fixture: string, size: 'sm' | 'xs' | 'lg'): Pick<Story, 'loaders' | 'render'> {
  const box = size === 'lg' ? GALLERY_PHOTO : CARD_PHOTO;
  return {
    loaders: [async () => ({ photo: await erasedFixtureUrl(`/fixtures/${fixture}.webp`) })],
    render: (args: PhotoDotsProps, { loaded }) => (
      <div
        className="relative overflow-hidden"
        style={{ ...box, background: `url(${loaded.photo}) center / cover no-repeat` }}
      >
        <PhotoDots {...args} size={size} className={cx('absolute', POSITION[size])} />
      </div>
    ),
  };
}

/**
 * Точки карточки, у которой фото с рамкой начинается в (x; y): внутренняя область — (x+1; y+1),
 * пилюля — в 8 от её правого и нижнего края. Область — пилюля ± 4 (ширина пилюли — до 82).
 */
function cardDots(ref: string, x: number, y: number): VisualParams {
  const innerRight = x + 1 + CARD_PHOTO.width;
  const innerBottom = y + 1 + CARD_PHOTO.height;
  return {
    ref,
    place: { x: x + 1, y: y + 1 },
    region: { x: innerRight - 8 - 86, y: innerBottom - 8 - 27, width: 90, height: 31 },
  };
}

// ── Сетка «Блузки и рубашки» [9300]: фото 10 / 200 × 80,67 / 387,33 ─────────────────────────

export const Grid9300Card1: Story = {
  name: 'sm, сетка 1 (9300)',
  tags: ['visual'],
  ...onPhoto('product-grid-1', 'sm'),
  parameters: { visual: cardDots('9300', 10, 80.67) },
};

export const Grid9300Card2: Story = {
  name: 'sm, сетка 2 (9300)',
  tags: ['visual'],
  ...onPhoto('product-grid-2', 'sm'),
  parameters: { visual: cardDots('9300', 200, 80.67) },
};

export const Grid9300Card3: Story = {
  name: 'sm, сетка 3 (9300)',
  tags: ['visual'],
  args: { count: 4 },
  ...onPhoto('product-grid-3', 'sm'),
  parameters: { visual: cardDots('9300', 10, 387.33) },
};

export const Grid9300Card4: Story = {
  name: 'sm, сетка 4 (9300)',
  tags: ['visual'],
  ...onPhoto('product-grid-4', 'sm'),
  parameters: { visual: cardDots('9300', 200, 387.33) },
};

// ── «Акции» [9318], xs: второй ряд на 1 ниже, чем у 9300 (388,33) ───────────────────────────

export const Promo9318Card1: Story = {
  name: 'xs, «Акции» 1 (9318)',
  tags: ['visual'],
  args: { count: 4 },
  ...onPhoto('product-promo-1', 'xs'),
  parameters: { visual: cardDots('9318', 10, 80.67) },
};

export const Promo9318Card2: Story = {
  name: 'xs, «Акции» 2 (9318)',
  tags: ['visual'],
  args: { count: 4 },
  ...onPhoto('product-promo-2', 'xs'),
  parameters: { visual: cardDots('9318', 200, 80.67) },
};

export const Promo9318Card3: Story = {
  name: 'xs, «Акции» 3 (9318)',
  tags: ['visual'],
  ...onPhoto('product-promo-3', 'xs'),
  parameters: { visual: cardDots('9318', 10, 388.33) },
};

export const Promo9318Card4: Story = {
  name: 'xs, «Акции» 4 (9318)',
  tags: ['visual'],
  ...onPhoto('product-promo-4', 'xs'),
  parameters: { visual: cardDots('9318', 200, 388.33) },
};

// ── Избранное [9321]: фото с 152,33 ──────────────────────────────────────────────────────────

export const Fav9321Card1: Story = {
  name: 'sm, избранное 1 (9321)',
  tags: ['visual'],
  args: { count: 3 },
  ...onPhoto('product-fav-1', 'sm'),
  parameters: { visual: cardDots('9321', 10, 152.33) },
};

export const Fav9321Card2: Story = {
  name: 'sm, избранное 2 (9321)',
  tags: ['visual'],
  args: { count: 4 },
  ...onPhoto('product-fav-2', 'sm'),
  parameters: { visual: cardDots('9321', 200, 152.33) },
};

// ── Страница поставщика [9317]: сетка с 380,33 ───────────────────────────────────────────────

export const Supplier9317Card1: Story = {
  name: 'sm, поставщик 1 (9317)',
  tags: ['visual'],
  ...onPhoto('product-supplier-1', 'sm'),
  parameters: { visual: cardDots('9317', 10, 380.33) },
};

export const Supplier9317Card2: Story = {
  name: 'sm, поставщик 2 (9317)',
  tags: ['visual'],
  args: { count: 4 },
  ...onPhoto('product-supplier-2', 'sm'),
  parameters: { visual: cardDots('9317', 200, 380.33) },
};

// ── Галерея товара [9301, 9302]: рамка 14–376 × 72,67–604,67, открыто второе фото ─────────────

/** Пилюля lg 132–258 × 564,67–593,67; область — ± 4. */
export const Gallery9301: Story = {
  name: 'lg, галерея (9301)',
  tags: ['visual'],
  args: { index: 1 },
  ...onPhoto('product-gallery-1', 'lg'),
  parameters: {
    visual: {
      ref: '9301',
      place: { x: 15, y: 73.67 },
      region: { x: 128, y: 560.67, width: 134, height: 37 },
    } satisfies VisualParams,
  },
};

/** 9302 — та же страница, прокрученная на 437 (refs.manifest.ts): пилюля на 127,67–156,67. */
export const Gallery9302: Story = {
  name: 'lg, галерея прокручена (9302)',
  tags: ['visual'],
  args: { index: 1 },
  ...onPhoto('product-gallery-1', 'lg'),
  parameters: {
    visual: {
      ref: '9302',
      place: { x: 15, y: 73.67 - 437 },
      region: { x: 128, y: 123.67, width: 134, height: 37 },
    } satisfies VisualParams,
  },
};

/** Все размеры на ровном фоне: sm (3 и 5 точек), xs (4) и lg (5) — для разработки, без эталона. */
export const Plain: Story = {
  name: 'sm, xs и lg на ровном фоне',
  render: (args) => (
    <div className="flex flex-col items-start gap-16 bg-text-muted p-16">
      <PhotoDots {...args} count={3} index={1} size="sm" />
      <PhotoDots {...args} count={5} index={0} size="sm" />
      <PhotoDots {...args} count={4} index={0} size="xs" />
      <PhotoDots {...args} count={5} index={1} size="lg" />
    </div>
  ),
  parameters: { visual: { place: { x: 16, y: 16 } } satisfies VisualParams },
};
