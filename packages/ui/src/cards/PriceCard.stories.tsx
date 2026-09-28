// Истории PriceCard: карточка цены на прокрученной странице товара [9302]. На 9301 от неё видна
// только полоса над нав-баром — её сверяет композиция «галерея + PriceCard» (ProductGallery).
//
// На верх карточки падает тень галереи (§12.1): без неё у карточки на 9302 нет верхнего края
// (эталон: тень #DADEE4 → карточка #E3E5E8), поэтому история рисует над карточкой и галерею —
// на своём месте (низ 167,67); сверяется только карточка.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { PriceCard } from './PriceCard.tsx';
import { ProductGallery } from './ProductGallery.tsx';

const meta = {
  title: 'Cards/PriceCard',
  component: PriceCard,
  args: { children: '1 700 ₽' },
} satisfies Meta<typeof PriceCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * «1 700 ₽» [9302]: карточка 18–372 × 177,67–237,67 под галереей (14–376, низ 167,67 — страница
 * прокручена на 437); область — карточка ± 4, без края галереи.
 */
export const Price9302: Story = {
  name: '«1 700 ₽» (9302)',
  tags: ['visual'],
  render: (args) => (
    <div className="flex flex-col items-center">
      <ProductGallery
        photos={['/fixtures/product-gallery-1.webp', '/fixtures/product-gallery-1.webp']}
        alt="Рубашка"
        startIndex={1}
      />
      <PriceCard {...args} className="mt-10" />
    </div>
  ),
  parameters: {
    visual: {
      ref: '9302',
      place: { x: 14, y: 72.67 - 437, width: 362 },
      region: { x: 14, y: 173.67, width: 362, height: 68 },
    } satisfies VisualParams,
  },
};

/** Длинная цена в тенге (валюта KZT, §8.5) — строка не переносится. [уточнить] Скриншота нет. */
export const LongPrice: Story = {
  name: 'Длинная цена',
  args: { children: '1 234 567 ₸' },
  parameters: { visual: { place: { x: 18, y: 177.67 } } satisfies VisualParams },
};

/** Загрузка (§12.7): скелетон на месте цены. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { children: <span className="block h-22 w-108 skeleton rounded-pill" /> },
  parameters: { visual: { place: { x: 18, y: 177.67 } } satisfies VisualParams },
};
