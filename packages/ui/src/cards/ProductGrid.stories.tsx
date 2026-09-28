// Истории ProductGrid: полные сетки эталонов — видимая часть над нав-баром (ниже — маска).
// Фото — вырезки из эталонов, из которых загрузчик стирает оверлеи эталона
// (visual/fixtures-manifest/product.ts, `erasedFixtureUrls`); внутренняя область каждого фото
// закрыта масками (`photoMasks`), открыты рамки фото с углами, оверлеи ± 6 и строки под фото —
// как у историй ProductCard. Остаточные расхождения карточек — в ProductCard.stories.tsx.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heart, MessageCircle } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SegmentedTabs } from '../controls/SegmentedTabs.tsx';
import { ProductCard, ProductCardSkeleton } from './ProductCard.tsx';
import { ProductGrid } from './ProductGrid.tsx';
import { SupplierAction, SupplierActionsCard } from './SupplierBlock.tsx';

/** Фото историй — адреса фикстур (строки): их оверлеи стирает загрузчик. */
type CardData = Omit<
  ComponentProps<typeof ProductCard>,
  'favoriteLabel' | 'href' | 'favorite' | 'photos'
> & {
  favorite?: boolean;
  photos: string[];
};

const meta = {
  title: 'Cards/ProductGrid',
  component: ProductGrid,
  args: { gutter: 10, children: null },
  argTypes: {
    gutter: { control: 'inline-radio', options: [10, 12] },
    children: { control: false },
  },
} satisfies Meta<typeof ProductGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Фото карусели: фикстура первым слайдом, остальные слайды не видны — та же картинка. */
const photos = (fixture: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${fixture}.webp`);

/**
 * Сетка из карточек: загрузчик стирает оверлеи эталона из фикстур до рендера (декоратор кадра
 * ждёт уже готовые картинки), рендер подставляет стёртые адреса. `before` — соседний элемент над
 * сеткой вне области сверки (тень карточки действий на 9317).
 */
function gridOf(items: CardData[], before?: () => ReactNode): Pick<Story, 'loaders' | 'render'> {
  return {
    loaders: [
      async () => ({ erased: await erasedFixtureUrls(items.flatMap((item) => item.photos)) }),
    ],
    render: (args, { loaded }) => {
      const erased = (loaded.erased ?? {}) as Record<string, string>;
      return (
        <>
          {before?.()}
          <ProductGrid {...args}>
            {items.map((item) => (
              <ProductCard
                key={item.photos[0]}
                href="#"
                favorite={false}
                favoriteLabel="В избранное"
                {...item}
                photos={item.photos.map((url) => erased[url] ?? url)}
              />
            ))}
          </ProductGrid>
        </>
      );
    },
  };
}

/** Нав-бар 9300/9317/9318/9321: 628,67–702,67 (§12.5), под ним — продолжение сетки. */
const NAV_MASK = {
  x: 0,
  y: 628.67,
  width: 390,
  height: 90,
  reason: 'Нав-бар 628,67–702,67 и низ экрана: карточки под баром (бар — BottomNav)',
};

/** Маски внутренней области фото карточек сетки (visual/fixtures-manifest/product.ts). */
function photoMasksOf(fixtures: string[]) {
  return fixtures.flatMap((name) => {
    const overlays = PHOTO_OVERLAYS[name];
    if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
    return photoMasks(overlays);
  });
}

/** Сетка с верхом `top` на всю ширину кадра; область — от верха сетки − 4 до низа кадра. */
function gridVisual(ref: string, top: number, fixtures: string[]): VisualParams {
  return {
    ref,
    place: { x: 0, y: top, width: 390 },
    region: { x: 0, y: top - 4, width: 390, height: 718.67 - (top - 4) },
    masks: [NAV_MASK, ...photoMasksOf(fixtures)],
  };
}

/** «Блузки и рубашки» [9300]: сетка с 80,67, шаг ряда 306,67. Названия 2-го ряда — под баром. */
export const List9300: Story = {
  name: 'Список (9300)',
  tags: ['visual'],
  ...gridOf([
    { photos: photos('product-grid-1', 5), price: '1 700 ₽', name: 'Рубашка' },
    { photos: photos('product-grid-2', 5), price: '500 ₽', name: 'Блузка' },
    { photos: photos('product-grid-3', 4), price: '250 ₽', name: 'Блузка', hot: 'Hot' },
    { photos: photos('product-grid-4', 5), price: '1 700 ₽', name: 'Рубашка с акцентом' },
  ]),
  parameters: {
    visual: gridVisual('9300', 80.67, [
      'product-grid-1',
      'product-grid-2',
      'product-grid-3',
      'product-grid-4',
    ]),
  },
};

/** «Акции» [9318]: точки xs, старые цены — второй ряд на 1 ниже (388,33). */
export const Promo9318: Story = {
  name: '«Акции» (9318)',
  tags: ['visual'],
  ...gridOf(
    [
      {
        photos: photos('product-promo-1', 4),
        discount: 33,
        price: '999 ₽',
        oldPrice: '1 500 ₽',
        name: 'Мужской костюм двойка',
      },
      {
        photos: photos('product-promo-2', 4),
        discount: 60,
        price: '799 ₽',
        oldPrice: '2 000 ₽',
        name: 'Костюм 3в-1',
      },
      {
        photos: photos('product-promo-3', 5),
        discount: 87,
        price: '200 ₽',
        oldPrice: '1 500 ₽',
        name: 'Кофта',
      },
      {
        photos: photos('product-promo-4', 5),
        discount: 80,
        price: '300 ₽',
        oldPrice: '1 500 ₽',
        name: 'Костюм двойка',
      },
    ].map((card) => ({ ...card, hot: 'Hot', dots: 'xs' as const })),
  ),
  parameters: {
    visual: gridVisual('9318', 80.67, [
      'product-promo-1',
      'product-promo-2',
      'product-promo-3',
      'product-promo-4',
    ]),
  },
};

/**
 * Избранное, товары [9321]: сетка с 152,33, оба сердца залиты. Над сеткой — табы «Товары 2 /
 * Поставщики 2» (вне области): свечение активного таба ложится на верх фото 1-й карточки.
 * У эталона «Мужской / спортивный костюм» — перенос после первого слова; в Chrome текст на 3 %
 * уже, без трекинга «спортивный» помещался бы в первую строку (см. ProductCard.tsx).
 */
export const Favorites9321: Story = {
  name: 'Избранное (9321)',
  tags: ['visual'],
  ...gridOf(
    [
      {
        photos: photos('product-fav-1', 3),
        favorite: true,
        price: '4 500 ₽',
        name: 'Мужской спортивный костюм',
      },
      {
        photos: photos('product-fav-2', 4),
        favorite: true,
        hot: 'Hot',
        price: '499 ₽',
        name: 'Мужской спортивный костюм',
      },
    ],
    () => (
      <SegmentedTabs
        aria-label="Избранное"
        tabs={[
          { value: 'products', label: 'Товары', count: 2 },
          { value: 'suppliers', label: 'Поставщики', count: 2 },
        ]}
        value="products"
        className="absolute"
        style={{ left: 10, top: 76.33 - 152.33, width: 370 }}
      />
    ),
  ),
  parameters: { visual: gridVisual('9321', 152.33, ['product-fav-1', 'product-fav-2']) },
};

/**
 * Страница поставщика [9317]: сетка с 380,33, строка цены над нав-баром. Над сеткой — карточка
 * действий (16–374 × 250,67–360,67, вне области): её тень ложится на верх фото.
 */
export const Supplier9317: Story = {
  name: 'Поставщик (9317)',
  tags: ['visual'],
  ...gridOf(
    [
      { photos: photos('product-supplier-1', 5), price: '1 100 ₽', name: 'Детский костюм' },
      { photos: photos('product-supplier-2', 4), price: '2 300 ₽', name: 'Костюм тройка' },
    ],
    () => (
      <SupplierActionsCard
        className="absolute"
        style={{ left: 16, top: 250.67 - 380.33, width: 358 }}
      >
        <SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>
        <SupplierAction icon={Heart}>Избранное</SupplierAction>
      </SupplierActionsCard>
    ),
  ),
  parameters: {
    visual: gridVisual('9317', 380.33, ['product-supplier-1', 'product-supplier-2']),
  },
};

/**
 * Поиск «Штаны» [9319]: поля 12, сетка с 166. Нав-бар стоит над клавиатурой (292,67–366,67),
 * ниже 382,33 — клавиатура (compareOnly манифеста).
 */
export const Search9319: Story = {
  name: 'Поиск, поля 12 (9319)',
  tags: ['visual'],
  args: { gutter: 12 },
  ...gridOf([
    { photos: photos('product-search-1', 4), price: '2 500 ₽', name: 'Штаны' },
    { photos: photos('product-search-2', 4), price: '1 500 ₽', name: 'Штаны' },
  ]),
  parameters: {
    visual: {
      ref: '9319',
      place: { x: 0, y: 166, width: 390 },
      region: { x: 0, y: 162, width: 390, height: 220.33 },
      masks: [
        {
          x: 0,
          y: 286,
          width: 390,
          height: 82,
          reason: 'Нав-бар поверх сетки: 292,67–366,67, тень и свечение над ним с ≈286',
        },
        ...photoMasksOf(['product-search-1', 'product-search-2']),
      ],
    } satisfies VisualParams,
  },
};

/** Загрузка (§12.7): скелетоны карточек в той же сетке. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: {
    children: [1, 2, 3, 4].map((key) => <ProductCardSkeleton key={key} />),
  },
  parameters: { visual: { place: { x: 0, y: 80.67, width: 390 } } satisfies VisualParams },
};
