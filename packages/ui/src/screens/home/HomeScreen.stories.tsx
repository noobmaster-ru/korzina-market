// Истории экрана «Главная» (этап 3.2): с доступом [9294], без доступа [9326] и прокрученная [9325],
// поиск на месте с клавиатурой [9319] и без неё [9459, этап 6.6]. Шаблон в ScreenStory (+ BottomNav, активна главная), сверка
// всего кадра (README, раздел «Экраны»). Тексты — TEXTS.md с брендом эталона, данные —
// ./story-data.tsx, карусель 9326 — общая с историей HotOffersCard.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../../visual/fixtures-manifest/product.ts';
import { HotCards9326, MASKS_9326, SCROLL_9326 } from '../../_fixtures/hot-9326.tsx';
import { HotCarousel } from '../../cards/HotOffersCard.tsx';
import { ProductCard } from '../../cards/ProductCard.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { NAV_OVER_LOCKED_GRID, screenVisual } from '../_layout/screen-visual.ts';
import { HomeScreen } from './HomeScreen.tsx';
import {
  HOME_HEADER,
  homeTiles,
  INFO_9294,
  SEARCH_9319,
  SEARCH_9459,
  SUBSCRIBE_9326,
} from './story-data.tsx';

const meta = {
  title: 'Screens/Home',
  component: HomeScreen,
  args: { header: HOME_HEADER },
  argTypes: { header: { control: false }, content: { control: false } },
} satisfies Meta<typeof HomeScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

type SearchItem = (typeof SEARCH_9319)[number];

/** Загрузчик выдачи: адреса фикстур без оверлеев эталона (`loaded.erased`). */
const searchLoader = (items: readonly SearchItem[]) => async () => ({
  erased: await erasedFixtureUrls(items.flatMap((item) => item.photos)),
});

/** Карточки выдачи; фото — стёртые загрузчиком адреса. */
function searchCards(items: readonly SearchItem[], loaded: Record<string, unknown>) {
  const erased = (loaded.erased ?? {}) as Record<string, string>;
  return items.map((item) => (
    <ProductCard
      key={item.id}
      href="#"
      favorite={false}
      favoriteLabel="В избранное"
      price={item.price}
      name={item.name}
      photos={item.photos.map((url) => erased[url] ?? url)}
    />
  ));
}

/** Маски фото выдачи: внутренность закрыта, открыты рамки, углы и оверлеи (как у ProductGrid). */
function searchMasks(fixtures: readonly string[]) {
  return fixtures.flatMap((name) => {
    const overlays = PHOTO_OVERLAYS[name];
    if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
    return photoMasks(overlays);
  });
}

/** Контент главной без доступа [9326]: карусель «Горячих» прокручена, как на эталоне. */
function noAccessContent() {
  return {
    mode: 'no-access' as const,
    subscribe: SUBSCRIBE_9326,
    hotOffers: {
      title: 'Горячие предложения',
      children: (
        <HotCarousel
          ref={(element) => {
            if (element) element.scrollLeft = SCROLL_9326;
          }}
        >
          <HotCards9326 />
        </HotCarousel>
      ),
    },
    tiles: homeTiles(),
  };
}

/** Главная с доступом [9294]: хедер, «ВАЖНО!», два ряда плиток над нав-баром. */
export const Access9294: Story = {
  name: 'С доступом (9294)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={{ mode: 'access', info: INFO_9294, tiles: homeTiles() }} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9294') },
};

/** Главная без доступа [9326]: «Оформить подписку» и «Горячие предложения», плитки ниже кадра. */
export const NoAccess9326: Story = {
  name: 'Без доступа (9326)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent()} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9326', { masks: MASKS_9326 }) },
};

/**
 * Главная без доступа, прокручена [9325]: строка с логотипом ушла, полоса с поиском закреплена.
 * Манифест сравнивает хедер и полосу нав-бара; полоса закрыта: сетку сквозь бар конкурент
 * размывает под замком, мы её показываем [решение 5] (`NAV_OVER_LOCKED_GRID`). Остаётся хедер.
 * Прокрутка — любая больше 51,33 (как у AppHeader 9325).
 */
export const Scrolled9325: Story = {
  name: 'Без доступа, прокручено (9325)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent()} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9325', { scrollY: 300, masks: [NAV_OVER_LOCKED_GRID] }) },
};

/**
 * Поиск на месте [9319]: в поле «Штаны», выдача с 166 (поля 12), нав-бар над клавиатурой: низ на
 * 366,67, то есть отступ 16 + 336. Клавиатуру (ниже 382,33) манифест не сравнивает. Фото — фикстуры
 * этого же эталона: внутренность закрыта масками, открыты рамки, углы и оверлеи (как у ProductGrid).
 */
export const Search9319: Story = {
  name: 'Поиск (9319)',
  tags: ['visual'],
  loaders: [searchLoader(SEARCH_9319)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0, bottomOffset: 352 }}>
      <HomeScreen
        {...args}
        header={{ ...HOME_HEADER, search: { placeholder: 'Поиск', defaultValue: 'Штаны' } }}
        content={{ mode: 'search', results: searchCards(SEARCH_9319, loaded) }}
      />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9319', {
      masks: searchMasks(['product-search-1', 'product-search-2']),
    }),
  },
};

/**
 * Поиск на месте без клавиатуры [9459]: «Трусы», хедер не сворачивается, выдача с 166 (поля 12),
 * ряд 2 — с 470,33; названия ряда 1 — в две строки. Ряд 2 уходит под нав-бар: внутренность фото
 * под маской и там, открыты рамки, углы и сердца.
 */
export const Search9459: Story = {
  name: 'Поиск, без клавиатуры (9459)',
  tags: ['visual'],
  loaders: [searchLoader(SEARCH_9459)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 4 }}>
      <HomeScreen
        {...args}
        header={{
          ...HOME_HEADER,
          favoritesCount: 4,
          search: { placeholder: 'Поиск', defaultValue: 'Трусы' },
        }}
        content={{ mode: 'search', results: searchCards(SEARCH_9459, loaded) }}
      />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9459', {
      masks: searchMasks([1, 2, 3, 4].map((n) => `product-search-9459-${n}`)),
    }),
  },
};

/** Данных старта ещё нет (bootstrap): только хедер. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} />
    </ScreenStory>
  ),
};
