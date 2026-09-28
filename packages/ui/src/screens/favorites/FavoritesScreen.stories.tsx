// Истории экрана «Избранное» (этап 2, шаг 3; состояния — этап 3.6): товары [9321], поставщики
// [9322] и пусто [9295] — тот же шаблон FavoritesScreen, сверка всего кадра (ScreenStory +
// BottomNav, screenVisual). Тексты — TEXTS.md «Избранное»; контент (товары, поставщики) — как на
// скриншотах, данные — ./favorites-data.tsx. Фото товаров — фикстуры из 9321 со стёртыми
// оверлеями (загрузчик `erasedFixtureUrls`, как у ProductGrid), аватары — фикстуры 9322.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../../visual/fixtures-manifest/product.ts';
import { ProductCard, ProductCardSkeleton } from '../../cards/ProductCard.tsx';
import { SupplierRow } from '../../cards/SupplierList.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { FavoritesScreen } from './FavoritesScreen.tsx';
import {
  FAVORITE_LABEL,
  FAVORITES_TEXTS,
  favoritesTabs,
  PRODUCTS_9321,
  SUPPLIERS_9322,
} from './favorites-data.tsx';

const meta = {
  title: 'Screens/Favorites',
  component: FavoritesScreen,
  args: {
    search: { placeholder: FAVORITES_TEXTS.searchPlaceholder },
    sort: { 'aria-label': FAVORITES_TEXTS.sortLabel },
    tabs: favoritesTabs(2, 2),
    tab: 'products',
    tabsLabel: FAVORITES_TEXTS.tabsLabel,
  },
} satisfies Meta<typeof FavoritesScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Маски внутренней области фото карточек: фикстура вырезана из этого же эталона и совпадает сама
 * с собой — открыты рамки фото с углами и оверлеи ± 6 (сердце, Hot, точки), как в ProductGrid
 * Favorites9321 (`photoMasks`, причина — в visual/fixtures-manifest/product.ts).
 */
function photoMasksOf(fixtures: string[]) {
  return fixtures.flatMap((name) => {
    const overlays = PHOTO_OVERLAYS[name];
    if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
    return photoMasks(overlays);
  });
}

/**
 * Избранное, товары [9321]: поиск + сортировка, табы «Товары 2 / Поставщики 2», сетка с 152,33,
 * оба сердца залиты, бейдж нав-бара 4 (товары + поставщики). Ниже сетки — пустой фон страницы.
 *
 * Остатки (review.png и edges просмотрены) — те же, что у компонентных историй: перенос и трекинг
 * «Мужской / спортивный костюм» (ProductCard), верхняя кромка поля поиска (FavoritesEmpty 9295),
 * неактивные иконки нав-бара на 0,67 выше на эталоне (BottomNav).
 */
export const Products9321: Story = {
  name: 'Избранное: товары (9321)',
  tags: ['visual'],
  loaders: [
    async () => ({ erased: await erasedFixtureUrls(PRODUCTS_9321.flatMap((p) => p.photos)) }),
  ],
  render: (args, { loaded }) => {
    const erased = (loaded.erased ?? {}) as Record<string, string>;
    return (
      <ScreenStory nav={{ active: 'favorites', favoritesCount: 4 }}>
        <FavoritesScreen {...args}>
          {PRODUCTS_9321.map((item) => (
            <ProductCard
              key={item.id}
              href="#"
              favorite
              favoriteLabel={FAVORITE_LABEL}
              price={item.price}
              name={item.name}
              hot={item.hot}
              photos={item.photos.map((url) => erased[url] ?? url)}
            />
          ))}
        </FavoritesScreen>
      </ScreenStory>
    );
  },
  parameters: {
    visual: screenVisual('9321', { masks: photoMasksOf(['product-fav-1', 'product-fav-2']) }),
  },
};

/**
 * Избранное, поставщики [9322]: поле поиска во всю ширину (сортировки нет), активен таб
 * «Поставщики», карточка-список 10–380 × 144,33–356, оба сердца залиты, бейдж 4.
 *
 * Остатки — как у SupplierList Favorites9322: эмодзи «2️⃣🅰️-3️⃣4️⃣» Chrome и iOS рисуют
 * по-разному, розовые свечения сердец на эталоне темнее (цвет, не граница).
 */
export const Suppliers9322: Story = {
  name: 'Избранное: поставщики (9322)',
  tags: ['visual'],
  args: { tab: 'suppliers' },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 4 }}>
      <FavoritesScreen {...args}>
        {SUPPLIERS_9322.map(({ id, ...row }) => (
          <SupplierRow key={id} {...row} favorite favoriteLabel={FAVORITE_LABEL} />
        ))}
      </FavoritesScreen>
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9322') },
};

/**
 * Пусто [9295] — тот же шаблон с текстом состояния (образец infra — Screens/FavoritesEmpty, та же
 * сверка).
 */
export const Empty9295: Story = {
  name: 'Избранное: пусто (9295)',
  tags: ['visual'],
  args: { tabs: favoritesTabs(0, 0), stateText: FAVORITES_TEXTS.empty },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 0 }}>
      <FavoritesScreen {...args} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9295') },
};

/** Поставщиков нет, товары есть: пустое состояние на «Поставщиках». [ждём скрин] */
export const SuppliersEmpty: Story = {
  name: 'Поставщики: пусто',
  args: { tab: 'suppliers', tabs: favoritesTabs(2, 0), stateText: FAVORITES_TEXTS.empty },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 2 }}>
      <FavoritesScreen {...args} />
    </ScreenStory>
  ),
};

/** Загрузка первой страницы (§12.7 loading): ряд скелетонов карточек. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { busy: true },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 4 }}>
      <FavoritesScreen {...args}>
        {[1, 2, 3, 4].map((key) => (
          <ProductCardSkeleton key={key} />
        ))}
      </FavoritesScreen>
    </ScreenStory>
  ),
};

/**
 * «Найти в избранном» без результатов: заглушка приложения (TEXTS.md) на месте пустого
 * состояния [9295]. [уточнить] Скриншота нет.
 */
export const SearchEmpty: Story = {
  name: 'Поиск: ничего не нашлось',
  args: {
    search: { placeholder: FAVORITES_TEXTS.searchPlaceholder, defaultValue: 'пальто' },
    stateText: FAVORITES_TEXTS.searchEmpty,
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 4 }}>
      <FavoritesScreen {...args} />
    </ScreenStory>
  ),
};

/**
 * Поставщики без доступа (решение 5): вместо списка — SubscribeCard [9326] с кнопкой оплаты,
 * счётчик поставщиков 0 (без доступа сервер их не отдаёт, §6.2). [уточнить] Скриншота нет,
 * тексты — заглушки приложения (TEXTS.md).
 */
export const SuppliersLocked: Story = {
  name: 'Поставщики: без доступа',
  args: { tab: 'suppliers', tabs: favoritesTabs(2, 0), locked: FAVORITES_TEXTS.locked },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 2 }}>
      <FavoritesScreen {...args} />
    </ScreenStory>
  ),
};
