// Истории ProductCardCompact: карточка карусели «Горячие предложения» [9326].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { hotCardMasks } from '../_fixtures/masks.ts';
import { ProductCardCompact, ProductCardCompactSkeleton } from './ProductCardCompact.tsx';

/** Фото из фикстур (visual/fixtures-manifest/home-catalog.ts). */
const img = (name: string) => <img src={`/fixtures/${name}.webp`} alt="" />;

const meta = {
  title: 'Cards/ProductCardCompact',
  component: ProductCardCompact,
  // 3-я карточка карусели 9326: цена «600 ₽», название под нав-баром — «Укороченное пальто».
  args: {
    image: img('hot-photo-3'),
    price: '600 ₽',
    name: 'Укороченное пальто',
    hot: 'Hot',
    favorite: false,
    favoriteLabel: 'В избранное',
    href: '#',
  },
  argTypes: {
    image: { control: false },
    onOpen: { action: 'open' },
    onToggleFavorite: { action: 'favorite' },
  },
  parameters: {
    visual: { place: { x: 177.33, y: 445.33 } } satisfies VisualParams,
  },
} satisfies Meta<typeof ProductCardCompact>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * 3-я карточка карусели [9326]: рамка фото 177,33–301,33 × 445,33–596,33, цена — cap 604,67.
 * Край карусели её не гасит (маска — до 57 и с 333). Фон кадра — `hot-card-bg` под карточкой
 * (#FDFDFE). Область — фото и цена с запасом 6 px по бокам и сверху; снизу — до 626: ниже
 * нав-бар (название под ним не видно). Тень фото обрезана колонкой 124 — в зазорах слева и
 * справа фон карточки.
 *
 * Hot и ♡ эталона из фикстуры стёрты (visual/fixtures-manifest/home-catalog.ts): их место
 * сверяют бейдж и кнопка карточки. Маски (`hotCardMasks`): внутренность фото — фикстура из этого
 * же эталона, сама с собой совпала бы и растворила границы оверлеев (открыты рамка с углами
 * и Hot, ♡ ± 6); внутренность ♡ — «сквозь стекло»: на эталоне сквозь подложку видно фото (блик
 * окна), в фикстуре на месте круга — гладкая заливка. Стекло FavoriteButton подобрано по 14
 * кругам со стёртым фоном (JSDoc PHOTO_GLASS).
 */
export const Card3_9326: Story = {
  name: 'Карусель, 3-я карточка (9326)',
  tags: ['visual'],
  parameters: {
    frame: { background: 'var(--color-hot-card-bg)' },
    visual: {
      ref: '9326',
      place: { x: 177.33, y: 445.33 },
      region: { x: 171.33, y: 439.33, width: 136, height: 186.67 },
      masks: hotCardMasks(177.33),
    } satisfies VisualParams,
  },
};

/**
 * 2-я карточка карусели [9326]: рамка фото 41,67–165,67 × 445,33–596,33, цена «499 ₽» — cap
 * 604,67. Левые 15 px (41,67–57) на эталоне пригашены маской края карусели (HotCarousel), в
 * одиночной истории маски нет: там эталон бледнее, границы те же. Название — «Костюм с
 * объемными…» (под нав-баром). Hot и ♡ эталона стёрты, внутренность ♡ — под масками, как
 * у Card3_9326.
 */
export const Card2_9326: Story = {
  name: 'Карусель, 2-я карточка (9326)',
  tags: ['visual'],
  args: { image: img('hot-photo-2'), price: '499 ₽', name: 'Костюм с объемными рукавами' },
  parameters: {
    frame: { background: 'var(--color-hot-card-bg)' },
    visual: {
      ref: '9326',
      place: { x: 41.67, y: 445.33 },
      region: { x: 35.67, y: 439.33, width: 136, height: 186.67 },
      masks: hotCardMasks(41.67),
    } satisfies VisualParams,
  },
};

/**
 * Без бейджа Hot (§12.7: бейдж — только у товаров с `is_hot`; в карусели Hot у всех). Фото —
 * заглушка: без Hot карточек на 9326 нет.
 */
export const WithoutHot: Story = { name: 'Без Hot', args: { hot: undefined, image: undefined } };

/**
 * [уточнить] В избранном: на 9326 все ♡ пустые; залитое стекло — рецепт FavoriteButton
 * (`favorite-btn-active`), скриншота нет.
 */
export const Favorite: Story = { name: 'В избранном', args: { favorite: true } };

/** Нажата (§12.7 pressed): вся ссылка — фото, Hot, цена и название, статикой `:active` у `pressable`. */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: '[&>a]:scale-97 [&>a]:brightness-96' },
};

/** Без фото — заглушка `placeholder` (§12.1). */
export const NoImage: Story = { name: 'Без фото', args: { image: undefined } };

/** Название длиннее двух строк — многоточие (§12.3 `product-name`). */
export const LongName: Story = {
  name: 'Длинное название',
  args: {
    image: img('hot-photo-2'),
    price: '499 ₽',
    name: 'Костюм с объемными рукавами и шортами из хлопка',
  },
};

/** [уточнить] Загрузка (§12.7): скелетон фото и цены, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <ProductCardCompactSkeleton />,
};
