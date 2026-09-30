// Истории страницы поставщика [9317; в избранном — 9462, этап 6.7] (этап 3.5): шаблон в ScreenStory (+ BottomNav, таб
// каталога), сверка всего кадра. Тексты — TEXTS.md «Поставщики», шапка и ассортимент — как на
// эталоне (./story-data.tsx). Фото товаров — фикстуры 9317 со стёртыми оверлеями (загрузчик
// `cardsLoader`, как в истории ProductGrid Supplier9317); загрузка, пустой ассортимент и ошибка —
// без эталона.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProductCardSkeleton } from '../../cards/ProductCard.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { cardsLoader, photoMasksOf, productCards, row3Masks } from '../catalog/list-data.tsx';
import { SupplierScreen } from './SupplierScreen.tsx';
import {
  PRODUCTS_9317,
  PRODUCTS_9462,
  SUPPLIER_9317,
  SUPPLIER_9462,
  SUPPLIERS_TEXTS,
} from './story-data.tsx';

const meta = {
  title: 'Screens/Supplier',
  component: SupplierScreen,
  args: {
    supplier: SUPPLIER_9317,
    backLabel: SUPPLIERS_TEXTS.back,
    contacts: { label: SUPPLIERS_TEXTS.contacts },
    favorite: { label: SUPPLIERS_TEXTS.favorite, pressed: false },
  },
} satisfies Meta<typeof SupplierScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Верх второго ряда сетки: сетка с 380,33, шаг ряда 306,67 (§12.5 «Список»). */
const ROW_2_TOP = 687;

/**
 * Страница поставщика [9317]: шапка 21,67–239, действия 250,67–360,67, сетка с 380,33. Фото
 * первого ряда закрыты масками внутренней области (как в ProductGrid Supplier9317), второй ряд —
 * полоса под нав-баром: фото без фикстур, открыты рамки, Hot левой карточки и сердца.
 *
 * Остатки (review.png и edges просмотрены) — как у компонентных историй: описание в шапке на 0,33
 * правее эталона (SupplierHeaderCard), иконки кнопок действий у эталона на 0,67 выше
 * (SupplierBlock ActionsCard9317), единичные точки у пилюль точек (ProductCard).
 */
export const Supplier9317: Story = {
  name: 'Поставщик (9317)',
  tags: ['visual'],
  loaders: [cardsLoader(PRODUCTS_9317)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SupplierScreen {...args}>{productCards(PRODUCTS_9317, loaded)}</SupplierScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9317', {
      masks: [
        ...photoMasksOf(['product-supplier-1', 'product-supplier-2']),
        ...row3Masks(
          ROW_2_TOP,
          true,
          'Второй ряд под нав-баром: видно 16 px фото, фикстуры нет (в истории — заглушка). ' +
            'Открыты рамка фото, сердце и бейдж ± 6',
        ),
      ],
    }),
  },
};

/**
 * Поставщик в избранном [9462]: MARELLA без описания — шапка 21,67–197, всё ниже — на 42 выше,
 * чем на 9317 (действия 208,67–318,67, сетка с 338,33); «Избранное» нажата — сердце залито.
 * Второй ряд сетки (с 645) — под нав-баром: фото без фикстур, открыты рамки и сердца.
 */
export const Favorite9462: Story = {
  name: 'В избранном (9462)',
  tags: ['visual'],
  args: {
    supplier: SUPPLIER_9462,
    favorite: { label: SUPPLIERS_TEXTS.favorite, pressed: true },
  },
  loaders: [cardsLoader(PRODUCTS_9462)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 5 }}>
      <SupplierScreen {...args}>{productCards(PRODUCTS_9462, loaded)}</SupplierScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9462', {
      masks: [
        ...photoMasksOf(['product-supplier-9462-1', 'product-supplier-9462-2']),
        ...row3Masks(
          ROW_2_TOP - 42,
          false,
          'Второй ряд под нав-баром: фото без фикстуры (в истории — заглушка). Открыты рамка ' +
            'фото и сердце ± 6',
        ),
      ],
    }),
  },
};

/**
 * Загрузка (§12.7 loading): скелетон шапки с той же пилюлей «Назад», действия доступны сразу
 * (id поставщика — из адреса), скелетоны карточек. [уточнить] Скриншота нет.
 */
export const Loading: Story = {
  name: 'Загрузка',
  args: { supplier: undefined, busy: true },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SupplierScreen {...args}>
        {[1, 2].map((key) => (
          <ProductCardSkeleton key={key} />
        ))}
      </SupplierScreen>
    </ScreenStory>
  ),
};

/** Товаров у поставщика нет (наша заглушка, TEXTS.md) — под карточкой действий. */
export const EmptyAssortment: Story = {
  name: 'Нет товаров',
  args: { productsStateText: 'У поставщика пока нет товаров.' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SupplierScreen {...args} />
    </ScreenStory>
  ),
};

/**
 * Поставщика нет (404) или нет доступа (402): остаётся «Назад» на своём месте и текст на высоте
 * пустого «Избранного» [9295]. [уточнить] Скриншота нет.
 */
export const NotFound: Story = {
  name: 'Поставщика нет',
  args: {
    supplier: undefined,
    stateText: 'Поставщик не найден. Возможно, его убрали из каталога.',
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SupplierScreen {...args} />
    </ScreenStory>
  ),
};

/**
 * Без доступа (решение 5): «Назад» и SubscribeCard [9326] вместо страницы. [уточнить] Скриншота
 * нет, тексты — заглушки приложения (TEXTS.md).
 */
export const Locked: Story = {
  name: 'Без доступа',
  args: { supplier: undefined, locked: SUPPLIERS_TEXTS.locked },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SupplierScreen {...args} />
    </ScreenStory>
  ),
};
