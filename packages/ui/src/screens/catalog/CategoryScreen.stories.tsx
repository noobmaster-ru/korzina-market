// Истории экрана «Категория» [9299 «Женщинам»; 9298 «Мужчинам» — прокручено на 72,67]
// (этап 2, шаг 3): шаблон в ScreenStory (+ BottomNav, таб каталога), сверка всего кадра.
// Тексты — TEXTS.md «Категория», «Поиск»; подпись кнопки — «Назад».
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { CategoryScreen } from './CategoryScreen.tsx';
import { MEN_ROWS, subcategoryRows, WOMEN_ROWS } from './story-data.tsx';

const meta = {
  title: 'Screens/Category',
  component: CategoryScreen,
  args: {
    search: { placeholder: 'Поиск' },
    title: 'Женщинам',
    backLabel: 'Назад',
    rows: null,
  },
  argTypes: { rows: { control: false } },
} satisfies Meta<typeof CategoryScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Категория «Женщинам» [9299]: весь кадр. */
export const Women9299: Story = {
  name: 'Категория (9299)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen {...args} rows={subcategoryRows(WOMEN_ROWS)} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9299') },
};

/** Категория «Мужчинам» [9298]: прокручено на 72,67 (refs.manifest). */
export const Men9298: Story = {
  name: 'Категория, прокручено (9298)',
  tags: ['visual'],
  args: { title: 'Мужчинам' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CategoryScreen {...args} rows={subcategoryRows(MEN_ROWS)} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9298') },
};
