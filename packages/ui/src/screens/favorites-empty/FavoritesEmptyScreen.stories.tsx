// Истории экрана «Избранное, пусто» [9295] — образец экранной истории (этап 2, шаг 3): экранный
// шаблон в ScreenStory (+ BottomNav), сверка всего кадра. Тексты — TEXTS.md «Избранное».
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { FavoritesEmptyScreen } from './FavoritesEmptyScreen.tsx';

const meta = {
  title: 'Screens/FavoritesEmpty',
  component: FavoritesEmptyScreen,
  args: {
    search: { placeholder: 'Найти в избранном' },
    sort: { 'aria-label': 'Сортировка' },
    tabs: [
      { value: 'products', label: 'Товары', count: 0 },
      { value: 'suppliers', label: 'Поставщики', count: 0 },
    ],
    tab: 'products',
    tabsLabel: 'Избранное',
    emptyText: 'В избранном пока пусто',
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'favorites', favoritesCount: 0 }}>
      <FavoritesEmptyScreen {...args} />
    </ScreenStory>
  ),
} satisfies Meta<typeof FavoritesEmptyScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Избранное, пусто [9295]: весь кадр. Маски — только углы экрана (screenVisual) и манифест
 * (индикатор Home). Остатки — как у компонентных историй: неактивные иконки нав-бара на 0,67
 * выше на эталоне (BottomNav Favorites9295), строка пустого состояния на 0,33 правее (EmptyState).
 * Результат: p95 0,75 / 0,47, в допуске 96,2 % / 99,8 %. Основная доля «только в эталоне» — верхняя
 * белая кромка поля поиска (y 10): страница над полем на эталоне темнее на 2–3 уровня (#F3F6FA
 * против #F6F8FD), перепад 10–11 уровней против наших 8–9 — у порога Собеля 30 кромка в кадре
 * находится не везде (в компонентной истории SearchField страница над полем на 1 уровень темнее,
 * и кромка находится). Тень поля вверх / стопы `gradient-page` у верха — [уточнить].
 */
export const Favorites9295: Story = {
  name: 'Избранное пусто (9295)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9295') },
};
