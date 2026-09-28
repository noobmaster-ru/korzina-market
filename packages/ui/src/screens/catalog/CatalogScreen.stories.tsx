// Истории экрана «Каталог» [9297; без доступа — 9328] (этап 2, шаг 3): шаблон в ScreenStory
// (+ BottomNav, активен каталог), сверка всего кадра. Тексты — TEXTS.md.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { NAV_OVER_LOCKED_GRID, screenVisual } from '../_layout/screen-visual.ts';
import { CatalogScreen } from './CatalogScreen.tsx';
import { catalogTiles } from './story-data.tsx';

const meta = {
  title: 'Screens/Catalog',
  component: CatalogScreen,
  args: { search: { placeholder: 'Поиск' }, tiles: null },
  argTypes: { tiles: { control: false } },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <CatalogScreen {...args} tiles={catalogTiles()} />
    </ScreenStory>
  ),
} satisfies Meta<typeof CatalogScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Каталог [9297]: весь кадр. */
export const Catalog9297: Story = {
  name: 'Каталог (9297)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9297') },
};

/**
 * Каталог без доступа [9328]: экран тот же, что с доступом — сетка видна, замка и размытия нет
 * [решение 5]. Манифест эталона сравнивает только поиск (0–86) и полосу нав-бара (622–718,67);
 * полоса закрыта — сквозь бар у конкурента размытая сетка (`NAV_OVER_LOCKED_GRID`).
 */
export const CatalogNoAccess9328: Story = {
  name: 'Каталог без доступа (9328)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9328', { masks: [NAV_OVER_LOCKED_GRID] }) },
};
