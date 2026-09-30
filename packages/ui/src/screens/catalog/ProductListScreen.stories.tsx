// Истории экрана «Список товаров» (этап 3.3): подкатегория [9300; «Аксессуары» «Нового Года» —
// 9448, этап 6.4], «Акции» [9318], «Горячие предложения» [9455, этап 6.5] и шторка сортировки
// поверх «Акций» [9320] — шаблон в ScreenStory (+ BottomNav, таб каталога), сверка
// всего кадра. Тексты — TEXTS.md «Акции и сортировка», подпись кнопки — «Назад». Карточки и фото —
// ./list-data.tsx (фикстуры эталонов со стёртыми оверлеями, как в историях ProductGrid).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProductCardSkeleton } from '../../cards/ProductCard.tsx';
import { type SortOption, SortSheet } from '../../sheets/SortSheet.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import {
  cardsLoader,
  PRODUCTS_9300,
  PRODUCTS_9318,
  PRODUCTS_9448,
  PRODUCTS_9455,
  photoMasksOf,
  productCards,
  row3Masks,
} from './list-data.tsx';
import { ProductListScreen } from './ProductListScreen.tsx';

/** Пункты сортировки и значения — TEXTS.md «Акции и сортировка», §6.2 `sort`. */
const SORT_OPTIONS: SortOption[] = [
  { value: 'price_asc', label: 'Дешевле' },
  { value: 'price_desc', label: 'Дороже' },
  { value: 'new', label: 'Новинки' },
];

const meta = {
  title: 'Screens/ProductList',
  component: ProductListScreen,
  args: {
    title: 'Блузки и рубашки',
    backLabel: 'Назад',
    // Подпись для скринридера: на скриншотах текста нет, в TEXTS.md тоже [уточнить].
    sort: { 'aria-label': 'Сортировка' },
  },
} satisfies Meta<typeof ProductListScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * «Блузки и рубашки» [9300]: весь кадр. Фото рядов 1–2 закрыты масками внутренней области
 * (открыты рамки, углы и оверлеи ± 6 — как в ProductGrid List9300), фото третьего ряда (полоса
 * под нав-баром) — без фикстур. Остатки (review.png и edges просмотрены) — единичные точки у
 * пилюль точек, как у ProductCard; цены второго ряда под баром (α 0,975) границ не дают, как
 * и у эталона.
 */
export const List9300: Story = {
  name: 'Список (9300)',
  tags: ['visual'],
  loaders: [cardsLoader(PRODUCTS_9300)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductListScreen {...args}>{productCards(PRODUCTS_9300, loaded)}</ProductListScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9300', {
      masks: [
        ...photoMasksOf(['product-grid-1', 'product-grid-2', 'product-grid-3', 'product-grid-4']),
        ...row3Masks(694, false),
      ],
    }),
  },
};

/**
 * «Акции» [9318]: тот же экран — скидки, старые цены, точки xs; второй ряд на 1 ниже (строка цены
 * со старой ценой выше). Маски — как у 9300; в полосе под баром открыты Hot левой карточки
 * третьего ряда и сердца. Остатки — те же, что у 9300.
 */
export const Promo9318: Story = {
  name: '«Акции» (9318)',
  tags: ['visual'],
  args: { title: 'Акции' },
  loaders: [cardsLoader(PRODUCTS_9318)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductListScreen {...args}>{productCards(PRODUCTS_9318, loaded)}</ProductListScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9318', {
      masks: [
        ...photoMasksOf([
          'product-promo-1',
          'product-promo-2',
          'product-promo-3',
          'product-promo-4',
        ]),
        ...row3Masks(696, true),
      ],
    }),
  },
};

/**
 * «Аксессуары» категории «Новый Год» [9448]: заголовок — название подкатегории (решение
 * заказчика 30.09.2026), три товара в сетке 9300; справа от третьего — пусто. Маски фото —
 * как у 9300.
 */
export const NewYear9448: Story = {
  name: '«Аксессуары» категории «Новый Год» (9448)',
  tags: ['visual'],
  args: { title: 'Аксессуары' },
  loaders: [cardsLoader(PRODUCTS_9448)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 4 }}>
      <ProductListScreen {...args}>{productCards(PRODUCTS_9448, loaded)}</ProductListScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9448', {
      masks: photoMasksOf(['product-acc-1', 'product-acc-2', 'product-acc-3']),
    }),
  },
};

/**
 * «Горячие предложения» [9455]: шеврон «ТОП товары недели» на главной [9451] — все товары Hot, у
 * каждой карточки бейдж Hot, скидок нет (§19 п. 32). Таб — как на кадре, «Каталог»: у конкурента
 * список открыт в каталоге, в приложении — в текущем табе [уточнить] (PLAN §19 п. 57). Маски фото —
 * как у 9300; в полосе под нав-баром открыты Hot обеих карточек третьего ряда.
 */
export const Hot9455: Story = {
  name: '«Горячие предложения» (9455)',
  tags: ['visual'],
  args: { title: 'Горячие предложения' },
  loaders: [cardsLoader(PRODUCTS_9455)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductListScreen {...args}>{productCards(PRODUCTS_9455, loaded)}</ProductListScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9455', {
      masks: [
        ...photoMasksOf(['product-hot-1', 'product-hot-2', 'product-hot-3', 'product-hot-4']),
        ...row3Masks(694, 'both'),
      ],
    }),
  },
};

/**
 * Шторка сортировки поверх «Акций» [9320]: выбраны «Новинки» (по умолчанию, §19 п. 35). Экран под
 * подложкой размыт (blur 8, §12.1 `backdrop`) и совпадает с эталоном: под шторкой конкурента —
 * тот же экран «Акций». Остаток — разделитель 1 (538,33) на пороге Собеля, как в SortSheet
 * Newest9320; цвет p95 14 — размытые фото под подложкой.
 */
export const Sort9320: Story = {
  name: 'Сортировка поверх «Акций» (9320)',
  tags: ['visual'],
  args: { title: 'Акции' },
  loaders: [cardsLoader(PRODUCTS_9318)],
  render: (args, { loaded }) => (
    <ScreenStory
      nav={{ active: 'catalog', favoritesCount: 0 }}
      sheet={
        <SortSheet
          open
          title="Какие товары показать сначала"
          options={SORT_OPTIONS}
          value="new"
          onValueChange={() => {}}
        />
      }
    >
      <ProductListScreen {...args}>{productCards(PRODUCTS_9318, loaded)}</ProductListScreen>
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9320') },
};

/** Загрузка первой страницы (§12.7 loading): скелетоны карточек. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductListScreen {...args} busy>
        {[1, 2, 3, 4].map((key) => (
          <ProductCardSkeleton key={key} />
        ))}
      </ProductListScreen>
    </ScreenStory>
  ),
};

/** Товаров нет (наша заглушка, TEXTS.md) — на высоте пустого «Избранного» [9295]. */
export const Empty: Story = {
  name: 'Пусто',
  args: { stateText: 'В этом разделе пока нет товаров.' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductListScreen {...args} />
    </ScreenStory>
  ),
};
