// Истории каркаса TabScreen (§5.1): свой скролл таба, фон, прокручиваемый с контентом, отступ
// под нав-бар и закреплённая полоса. Демо без эталона: скриншота каркаса отдельно нет, экраны
// сверяются своими историями (screens/<группа>).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../../visual/harness/shared.ts';
import { SearchField } from '../../controls/SearchField.tsx';
import { ScreenStory } from './ScreenStory.tsx';
import { TabScreen } from './TabScreen.tsx';

const meta = {
  title: 'Screens/_layout/TabScreen',
  component: TabScreen,
  args: { children: null },
} satisfies Meta<typeof TabScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Заглушки контента: карточки 358 × 120 через 12 — выше экрана, чтобы было что прокручивать. */
function Cards({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-12 px-16 pt-16">
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: статичные заглушки
        <div key={i} className="h-120 rounded-22 bevel bg-surface shadow-card" />
      ))}
    </div>
  );
}

/**
 * Прокрутка: `visual.scrollY` прокручивает корень TabScreen (`data-tab-screen`), а не кадр.
 * Внизу — отступ 106 под нав-бар (§5.1). Проверка: `visual:compare -- <id> --ref 9295 --scroll 200`
 * печатает фактическую прокрутку (сверка при этом, конечно, FAIL — эталона у демо нет).
 */
export const Scrolled: Story = {
  name: 'Прокрутка 200, нав-бар',
  render: () => (
    <ScreenStory nav={{ active: 'catalog' }}>
      <TabScreen>
        <Cards count={8} />
      </TabScreen>
    </ScreenStory>
  ),
  parameters: { visual: { scrollY: 200 } satisfies VisualParams },
};

/**
 * Слоты `header` (уезжает) и `pinned` (sticky, `z-sticky`) — как на главной [9325]: строка
 * с логотипом уезжает, синяя полоса с поиском закрепляется. Размеры условные, сверка — у главной.
 */
export const Pinned: Story = {
  name: 'header + pinned, прокрутка 120',
  render: () => (
    <ScreenStory nav={{ active: 'home' }}>
      <TabScreen
        header={<div className="h-65 bg-brand-blue" />}
        pinned={
          <div className="bg-brand-blue px-16 pb-12">
            <SearchField variant="hero" placeholder="Поиск" />
          </div>
        }
      >
        <Cards count={8} />
      </TabScreen>
    </ScreenStory>
  ),
  parameters: { visual: { scrollY: 120 } satisfies VisualParams },
};
