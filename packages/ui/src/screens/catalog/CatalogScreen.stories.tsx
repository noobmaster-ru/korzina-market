// Истории экрана «Каталог» [9297; без доступа — 9328] (этап 2, шаг 3): шаблон в ScreenStory
// (+ BottomNav, активен каталог), сверка всего кадра. Тексты — TEXTS.md. Поиск на месте
// (этап 3.3) — без эталона: выдачи в каталоге на скриншотах нет.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { NAV_OVER_LOCKED_GRID, screenVisual } from '../_layout/screen-visual.ts';
import { CatalogScreen } from './CatalogScreen.tsx';
import { cardsLoader, PRODUCTS_9300, productCards } from './list-data.tsx';
import { catalogTiles } from './story-data.tsx';

const meta = {
  title: 'Screens/Catalog',
  component: CatalogScreen,
  args: { search: { placeholder: 'Поиск' }, content: { mode: 'tiles', tiles: null } },
  argTypes: { content: { control: false } },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CatalogScreen {...args} content={{ mode: 'tiles', tiles: catalogTiles() }} />
    </ScreenStory>
  ),
} satisfies Meta<typeof CatalogScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Каталог [9297]: весь кадр. Остаток (review.png и edges просмотрены): пятый ряд плиток под
 * нав-баром у нас без картинок — фикстур нет, у эталона сквозь бар видны их фото.
 */
export const Catalog9297: Story = {
  name: 'Каталог (9297)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9297') },
};

/**
 * Каталог без доступа [9328]: экран тот же, что с доступом — сетка видна, замка и размытия нет
 * [решение 5]. Манифест эталона сравнивает только поиск (0–86) и полосу нав-бара (622–718,67);
 * полоса закрыта — сквозь бар у конкурента размытая сетка (`NAV_OVER_LOCKED_GRID`). Тень под
 * полем — `shadow-input` по замеру этапа 3 (с тенью PLAN здесь было 82 % в допуске).
 */
export const CatalogNoAccess9328: Story = {
  name: 'Каталог без доступа (9328)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9328', { masks: [NAV_OVER_LOCKED_GRID] }) },
};

/**
 * Поиск на месте, `/catalog?q=` [ждём скрин]: выдача вместо плиток — сетка с поиска главной
 * [9319] (поля 12), с места плиток.
 */
export const Search: Story = {
  name: 'Поиск',
  args: { search: { placeholder: 'Поиск', defaultValue: 'Блузка' } },
  loaders: [cardsLoader(PRODUCTS_9300)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CatalogScreen
        {...args}
        content={{ mode: 'search', results: productCards(PRODUCTS_9300, loaded) }}
      />
    </ScreenStory>
  ),
};

/**
 * Пустая выдача [9461]: «Мужские трусы» — «Товары не найдены» (cap 198) под полем, нав-бар над
 * клавиатурой (низ 366,67 — отступ 16 + 336, как у 9319). Клавиатуру (ниже 382,33) манифест
 * не сравнивает.
 */
export const SearchEmpty9461: Story = {
  name: 'Поиск: пусто (9461)',
  tags: ['visual'],
  args: { search: { placeholder: 'Поиск', defaultValue: 'Мужские трусы' } },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 4, bottomOffset: 352 }}>
      <CatalogScreen
        {...args}
        content={{ mode: 'search', results: null, stateText: 'Товары не найдены' }}
      />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9461') },
};
