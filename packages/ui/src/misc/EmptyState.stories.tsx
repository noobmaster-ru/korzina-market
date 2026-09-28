// Истории EmptyState: пустое «Избранное» [9295].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { EmptyState } from './EmptyState.tsx';

const meta = {
  title: 'Misc/EmptyState',
  component: EmptyState,
  args: { children: 'В избранном пока пусто' },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * «Избранное», товаров нет [9295], §12.5: cap ≈240, по центру. Строка шириной в экран с 236 —
 * cap на 240. Область — текст (100–290,33 × 240–254,33 с выносными) с запасом 6 px.
 * Остаток (p95 0,33): строка на 0,33 правее (центр 195,5 против 195,17).
 */
export const Favorites9295: Story = {
  name: 'Избранное пусто (9295)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9295',
      place: { x: 0, y: 236, width: 390 },
      region: { x: 94, y: 234, width: 202.33, height: 26.33 },
    } satisfies VisualParams,
  },
};
