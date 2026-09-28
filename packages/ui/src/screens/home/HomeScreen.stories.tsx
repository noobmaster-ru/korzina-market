// Истории экрана «Главная» (этап 3.2): с доступом [9294], без доступа [9326] и прокрученная [9325],
// поиск на месте с клавиатурой [9319]. Шаблон в ScreenStory (+ BottomNav, активна главная), сверка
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
import { HOME_HEADER, homeTiles, INFO_9294, SEARCH_9319, SUBSCRIBE_9326 } from './story-data.tsx';

const meta = {
  title: 'Screens/Home',
  component: HomeScreen,
  args: { header: HOME_HEADER },
  argTypes: { header: { control: false }, content: { control: false } },
} satisfies Meta<typeof HomeScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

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
  loaders: [
    async () => ({ erased: await erasedFixtureUrls(SEARCH_9319.flatMap((item) => item.photos)) }),
  ],
  render: (args, { loaded }) => {
    const erased = (loaded.erased ?? {}) as Record<string, string>;
    return (
      <ScreenStory nav={{ active: 'home', favoritesCount: 0, bottomOffset: 352 }}>
        <HomeScreen
          {...args}
          header={{ ...HOME_HEADER, search: { placeholder: 'Поиск', defaultValue: 'Штаны' } }}
          content={{
            mode: 'search',
            results: SEARCH_9319.map((item) => (
              <ProductCard
                key={item.id}
                href="#"
                favorite={false}
                favoriteLabel="В избранное"
                price={item.price}
                name={item.name}
                photos={item.photos.map((url) => erased[url] ?? url)}
              />
            )),
          }}
        />
      </ScreenStory>
    );
  },
  parameters: {
    visual: screenVisual('9319', {
      masks: ['product-search-1', 'product-search-2'].flatMap((name) => {
        const overlays = PHOTO_OVERLAYS[name];
        if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
        return photoMasks(overlays);
      }),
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
