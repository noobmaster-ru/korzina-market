// Истории экрана «Категория» [9299 «Женщинам»; 9298 «Мужчинам» — прокручено на 72,67; 9447
// «Новый Год»] (этап 2, шаг 3; этап 6.4): шаблон в ScreenStory (+ BottomNav, таб каталога), сверка всего кадра.
// Тексты — TEXTS.md «Категория», «Поиск»; подпись кнопки — «Назад». Поиск на месте и текст
// состояния (этап 3.3) — без эталона.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { CategoryScreen } from './CategoryScreen.tsx';
import { cardsLoader, PRODUCTS_9300, productCards } from './list-data.tsx';
import { MEN_ROWS, NEW_YEAR_ROWS, subcategoryRows, WOMEN_ROWS } from './story-data.tsx';

const meta = {
  title: 'Screens/Category',
  component: CategoryScreen,
  args: {
    search: { placeholder: 'Поиск' },
    title: 'Женщинам',
    backLabel: 'Назад',
    content: { mode: 'list', rows: null },
  },
  argTypes: { content: { control: false } },
} satisfies Meta<typeof CategoryScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Категория «Женщинам» [9299]: весь кадр. Строка «Футболки и топы» под нав-баром сходится после
 * α бара 0,975 (замер этапа 3, JSDoc `nav`): при 0,95 её подпись просвечивала вдвое сильнее
 * эталона и давала лишние границы (94,8 % в допуске). Остаток (review.png и edges просмотрены):
 * ниже бара у эталона начинается следующая строка (миниатюра с 705,67, подпись в 2 строки) —
 * у нас список кончается, видна кромка карточки; большую часть полосы закрывают маски углов
 * экрана и индикатора Home.
 */
export const Women9299: Story = {
  name: 'Категория (9299)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen {...args} content={{ mode: 'list', rows: subcategoryRows(WOMEN_ROWS) }} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9299') },
};

/**
 * Категория «Мужчинам» [9298]: прокручено на 72,67 (refs.manifest). «Толстовки, свитшоты, худи»
 * под нав-баром — как на 9299 (α бара). Остаток: ниже бара у эталона верх миниатюры следующей
 * строки (711–718,67).
 */
export const Men9298: Story = {
  name: 'Категория, прокручено (9298)',
  tags: ['visual'],
  args: { title: 'Мужчинам' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen {...args} content={{ mode: 'list', rows: subcategoryRows(MEN_ROWS) }} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9298') },
};

/**
 * Категория «Новый Год» [9447]: одна подкатегория «Аксессуары» без картинки (плейсхолдер) —
 * карточка списка кончается над нав-баром.
 */
export const NewYear9447: Story = {
  name: 'Категория «Новый Год» (9447)',
  tags: ['visual'],
  args: { title: 'Новый Год' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 4 }}>
      <CategoryScreen {...args} content={{ mode: 'list', rows: subcategoryRows(NEW_YEAR_ROWS) }} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9447') },
};

/**
 * Поиск на месте, `?q=` [ждём скрин]: шапка с «назад» остаётся, выдача по всему каталогу
 * (§19 п. 38) — на месте списка.
 */
export const Search: Story = {
  name: 'Поиск',
  args: { search: { placeholder: 'Поиск', defaultValue: 'Блузка' } },
  loaders: [cardsLoader(PRODUCTS_9300)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen
        {...args}
        content={{ mode: 'search', results: productCards(PRODUCTS_9300, loaded) }}
      />
    </ScreenStory>
  ),
};

/** Категория не загрузилась (наша заглушка, TEXTS.md): текст вместо списка. [уточнить] */
export const LoadError: Story = {
  name: 'Ошибка загрузки',
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen
        {...args}
        content={{
          mode: 'list',
          rows: null,
          stateText: 'Не удалось загрузить. Проверьте подключение к интернету.',
        }}
      />
    </ScreenStory>
  ),
};
