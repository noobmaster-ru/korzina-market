// Истории FilterCard (§12.7): карточка фильтра поставщиков [9314] и с выбором [9446] — со сверкой;
// длинные названия чипов — без тега (перенос рядов).
//
// Остаток 9314 (p95 0,47 / 0,67): верхний край карточки (светлая рамка на светлом фоне) у эталона
// местами ниже порога границ; кнопка «Фильтры» — PrimaryButton, её остаток — в её историях.
// Остаток 9446 (p95 1,2 / 2,0; 100 % / 95 %): заливка чипов у эталона к правому краю светлее на
// 3–4 уровня (#F4F9FF против #F1F6FC у `recipe-choice-chip`), и граница правой дуги каймы есть
// только у нас; зазор между чипами в ряду у эталона ≈8,33 против 9 — 2-й чип ряда правее на 1–1,33.
// Отдельный градиент не заводим: на экране [Screens/Suppliers Filtered9446] — 98,6 % / 97,4 %.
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
 * С выбором [9446]: «3 выбрано», подзаголовок в две строки, чипы 188–219 и 228–259 (зазоры 9),
 * «Сбросить» — последним. Эталон на 1,33 ниже 9314 (отскок прокрутки): карточка 74–274.
 * Область — карточка ± 6 (снизу до 280: дальше тень списка с 286).
 */
export const Selected9446: Story = {
  name: '3 выбрано (9446)',
  tags: ['visual'],
  args: {
    title: '3 выбрано',
    subtitle: 'Поставщики с товарами выбранных категорий',
    chips: [
      { key: '1', label: 'Новый Год' },
      { key: '4', label: 'Одежда для детей' },
      { key: '5', label: 'Обувь' },
    ],
    reset: { label: 'Сбросить' },
  },
  parameters: {
    visual: {
      ref: '9446',
      place: { x: 10, y: 74, width: 370 },
      region: { x: 4, y: 68, width: 382, height: 212 },
    } satisfies VisualParams,
  },
};

/** Длинные названия: чипы переносятся рядами по ширине карточки. */
export const LongChips: Story = {
  name: 'Много категорий',
  args: {
    title: '5 выбрано',
    subtitle: 'Поставщики с товарами выбранных категорий',
    chips: [
      'Косметика и парфюмерия',
      'Товары для дома',
      'Одежда для детей',
      'Канцтовары',
      'Обувь',
    ].map((label, index) => ({ key: String(index), label })),
    reset: { label: 'Сбросить' },
  },
  parameters: { visual: { place: { x: 10, y: 72.67, width: 370 } } satisfies VisualParams },
};
