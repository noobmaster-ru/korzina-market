// Истории SegmentedTabs (§12.7): «Избранное» — 9295 (пусто, «0»), 9321 (активны «Товары», «2»)
// и 9322 (активны «Поставщики», «2»). Тексты — TEXTS.md: «Товары», «Поставщики».
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SearchField } from './SearchField.tsx';
import { type SegmentedTab, SegmentedTabs } from './SegmentedTabs.tsx';

type FavoritesTab = 'products' | 'suppliers';

function favoritesTabs(products: number, suppliers: number) {
  return [
    { value: 'products', label: 'Товары', count: products },
    { value: 'suppliers', label: 'Поставщики', count: suppliers },
  ] as const satisfies readonly [SegmentedTab<FavoritesTab>, SegmentedTab<FavoritesTab>];
}

const FavoritesTabs = SegmentedTabs<FavoritesTab>;

const meta = {
  title: 'Controls/SegmentedTabs',
  component: FavoritesTabs,
  args: { tabs: favoritesTabs(0, 0), value: 'products', 'aria-label': 'Избранное' },
  argTypes: {
    value: { control: 'inline-radio', options: ['products', 'suppliers'] },
  },
} satisfies Meta<typeof FavoritesTabs>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Табы 10–380 × 76,33–130,33 (§12.5) с запасом 6 px; снизу в области — начало свечения
 * `glow-tab` активного таба. `place` — с верха кадра: над табами история рисует поле поиска
 * «Избранного» (10–326 или 10–380 × 10–62,33, как на эталоне) — его тень `shadow-input`
 * затемняет страницу у верхнего края табов (#E7EBF0 над «Поставщиками» на 9295), и белая
 * рамка неактивного таба видна только на этом фоне. Само поле в область не входит.
 */
function tabsVisual(ref: string): VisualParams {
  return {
    ref,
    place: { x: 10, y: 10, width: 370 },
    region: { x: 4, y: 70.33, width: 382, height: 66 },
  };
}

/** Подложка: поле поиска над табами — `wide` на «Поставщиках» (9322), иначе 316 (9295/9321). */
function withSearch(wide: boolean): Story['render'] {
  return (args) => (
    <div className="flex flex-col gap-14">
      <SearchField placeholder="Найти в избранном" className={wide ? 'w-370' : 'w-316'} />
      <FavoritesTabs {...args} />
    </div>
  );
}

/**
 * Избранное, пусто [9295]: активны «Товары», оба счётчика «0».
 * Остаток (p95 0,47–0,67, в допуске 98,4–98,9 % на всех трёх): строка блика под верхней
 * рамкой неактивного таба (292–315 × 78) и край скругления у низа активного. Цвет p95 7 (с
 * токенами было 10–12): заливка и свечение активного таба подобраны по 9295 (см. ACTIVE в
 * компоненте), внутри таба остаток — вертикальный оттенок эталона (верх синее на 3–6); над
 * табами эталон темнее на 4–7 — тень поля поиска `shadow-input` и кнопки сортировки (её в
 * истории нет).
 */
export const Empty9295: Story = {
  name: 'Товары 0 / Поставщики 0 (9295)',
  tags: ['visual'],
  render: withSearch(false),
  parameters: { visual: tabsVisual('9295') },
};

/** Избранное, товары [9321]: активны «Товары», «2» и «2». */
export const Products9321: Story = {
  name: 'Товары 2 активен (9321)',
  tags: ['visual'],
  args: { tabs: favoritesTabs(2, 2) },
  render: withSearch(false),
  parameters: { visual: tabsVisual('9321') },
};

/** Избранное, поставщики [9322]: активны «Поставщики». */
export const Suppliers9322: Story = {
  name: 'Поставщики 2 активен (9322)',
  tags: ['visual'],
  args: { tabs: favoritesTabs(2, 2), value: 'suppliers' },
  render: withSearch(true),
  parameters: { visual: tabsVisual('9322') },
};

/** Переключение кликом и стрелками (состояние — в истории, как у экрана). */
export const Interactive: Story = {
  name: 'Переключение',
  render: (args) => {
    const [value, setValue] = useState<FavoritesTab>('products');
    return <FavoritesTabs {...args} value={value} onValueChange={setValue} />;
  },
  parameters: { visual: { place: { x: 10, y: 76.33, width: 370 } } satisfies VisualParams },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` у неактивного таба. */
export const Pressed: Story = {
  name: 'Нажат неактивный таб',
  args: { className: '[&>button:last-child]:scale-97 [&>button:last-child]:brightness-96' },
  parameters: { visual: { place: { x: 10, y: 76.33, width: 370 } } satisfies VisualParams },
};
