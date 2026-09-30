// Истории ProductCardCompact: карточка карусели «ТОП товары недели» [9451].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { topCardMasks } from '../_fixtures/masks.ts';
import { ProductCardCompact, ProductCardCompactSkeleton } from './ProductCardCompact.tsx';

/** Фото из фикстур (visual/fixtures-manifest/home-catalog.ts). */
const img = (name: string) => <img src={`/fixtures/${name}.webp`} alt="" />;

const meta = {
  title: 'Cards/ProductCardCompact',
  component: ProductCardCompact,
  // 3-я карточка ленты 9451 (первая целиком видна): «1 000 ₽», «Трикотажный костюм».
  args: {
    image: img('top-photo-2'),
    price: '1 000 ₽',
    name: 'Трикотажный костюм',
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
    visual: { place: { x: 142.33, y: 156.67 } } satisfies VisualParams,
  },
} satisfies Meta<typeof ProductCardCompact>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Карточка «ТОП товары недели» [9451]: рамка фото 142,33–266,33 × 156,67–307,67, цена — cap
 * 316,67, название в две строки — базовые линии 350 / 364. Край карусели её не гасит. Фон
 * кадра — фон карточки блока (#FDFDFE). Область — фото, цена и название с запасом 6 px. Тень
 * фото обрезана колонкой 124 — в зазорах слева и справа фон карточки.
 *
 * ♡ эталона из фикстуры стёрт (visual/fixtures-manifest/home-catalog.ts): его место сверяет
 * кнопка карточки. Маски (`topCardMasks`): внутренность фото — фикстура из этого же эталона
 * (открыты рамка с углами и ♡ ± 6), внутренность ♡ — «сквозь стекло».
 */
export const Card_9451: Story = {
  name: 'Карусель, карточка (9451)',
  tags: ['visual'],
  parameters: {
    frame: { background: 'var(--color-hot-card-bg)' },
    visual: {
      ref: '9451',
      place: { x: 142.33, y: 156.67 },
      region: { x: 136.33, y: 150.67, width: 136, height: 220 },
      masks: topCardMasks(142.33),
    } satisfies VisualParams,
  },
};

/**
 * [уточнить] В избранном: на 9451 все ♡ пустые; залитое стекло — рецепт FavoriteButton
 * (`favorite-btn-active`), скриншота нет.
 */
export const Favorite: Story = { name: 'В избранном', args: { favorite: true } };

/** Нажата (§12.7 pressed): вся ссылка — фото, цена и название, статикой `:active` у `pressable`. */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: '[&>a]:scale-97 [&>a]:brightness-96' },
};

/** Без фото — заглушка `placeholder` (§12.1). */
export const NoImage: Story = { name: 'Без фото', args: { image: undefined } };

/** Название длиннее двух строк — многоточие («…ртка с…» [9451]). */
export const LongName: Story = {
  name: 'Длинное название',
  args: { name: 'Женская зимняя куртка с капюшоном и мехом' },
};

/** [уточнить] Загрузка (§12.7): скелетон фото и цены, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <ProductCardCompactSkeleton />,
};
