// Истории FilterCard (§12.7): карточка фильтра поставщиков [9314] — со сверкой. Выбранный фильтр —
// [ждём скрин]: вида нет, тексты те же пропсы (история «Длинный заголовок» — только перенос).
//
// Остаток (p95 0,47 / 0,67): верхний край карточки (светлая рамка на светлом фоне) у эталона
// местами ниже порога границ; кнопка «Фильтры» — PrimaryButton, её остаток — в её историях.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { FilterCard } from './FilterCard.tsx';

const meta = {
  title: 'Cards/FilterCard',
  component: FilterCard,
  args: {
    label: 'Категории',
    title: 'Все категории',
    subtitle: 'Показаны все поставщики каталога',
    buttonLabel: 'Фильтры',
  },
} satisfies Meta<typeof FilterCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Поставщики [9314]: карточка 10–380 × 72,67–188,67. Область — карточка ± 6 (снизу до 194,67:
 * дальше тень карточки-списка с 200,67).
 */
export const Default9314: Story = {
  name: 'Все категории (9314)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9314',
      place: { x: 10, y: 72.67, width: 370 },
      region: { x: 4, y: 66.67, width: 382, height: 128 },
    } satisfies VisualParams,
  },
};

/**
 * [ждём скрин] Выбранный фильтр: вида на скриншотах нет. Здесь только проверка переноса длинного
 * заголовка и подзаголовка при тех же токенах.
 */
export const LongTitle: Story = {
  name: 'Длинный заголовок',
  args: {
    title: 'Женщинам, Мужчинам, Одежда для детей',
    subtitle: 'Показаны поставщики выбранных категорий',
  },
  parameters: { visual: { place: { x: 10, y: 72.67, width: 370 } } satisfies VisualParams },
};
