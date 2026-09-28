// Истории BottomSheet (§12.7): оболочка шторки — ручка, заголовок, подзаголовок, фон, верхние углы,
// подложка. Сверка шапки — на 9303 (с подзаголовком-именем) и 9320 (заголовок в 2 строки);
// содержимое здесь — пустой блок высотой как у настоящего (шторка стоит от низа вьюпорта), целиком
// шторки сверяются в историях SupplierContactsSheet, SortSheet и CategoryPickerSheet.
//
// Фон шторки полупрозрачный (см. BottomSheet): здесь под ней подложка над фоном кадра, и цвет
// выходит как у `gradient-sheet` на 9303/9320; просвечивающий список 9315 — в истории
// CategoryPickerSheet.
//
// Остаток (p95 0,67–0,75): шторка стоит от низа вьюпорта 719 — на 0,33 ниже эталона (кадр
// 718,67); глифы заголовка — в пределах 0,33–0,67 (трекинг подобран по ширине строк).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { BottomSheet } from './BottomSheet.tsx';

const meta = {
  title: 'Sheets/BottomSheet',
  component: BottomSheet,
  args: { defaultOpen: true, title: 'Контакты поставщика' },
} satisfies Meta<typeof BottomSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Подложка над шторкой: на эталоне под ней размытый экран, в истории — фон кадра. */
const BACKDROP_REASON =
  'Подложка над шторкой: на эталоне под ней размытый экран, в истории — фон кадра';

/**
 * Шапка «Контакты поставщика» [9303]: верх 444,33, ручка 463–468, cap заголовка 491,67, cap
 * подзаголовка 528,67. Содержимое — блок высотой как у строки контакта с нижним отступом
 * (72 + 86,67). Область — шапка до 556 (строка контакта с 560 — в истории ContactRow).
 */
export const Header9303: Story = {
  name: 'Шапка с подзаголовком (9303)',
  tags: ['visual'],
  args: {
    subtitle: 'Женская и мужская одежда',
    subtitleVariant: 'body',
    children: <div aria-hidden className="h-[158.67px]" />,
  },
  parameters: {
    visual: {
      ref: '9303',
      region: { x: 0, y: 438.33, width: 390, height: 556 - 438.33 },
      masks: [{ x: 0, y: 438.33, width: 390, height: 3, reason: BACKDROP_REASON }],
    } satisfies VisualParams,
  },
};

/**
 * Заголовок в 2 строки [9320]: верх 373,33, ручка 392,33–397,33, cap 421,33, базовые линии
 * 437,33 / 461,33 (шаг 24). Содержимое — блок высотой как у трёх строк сортировки с нижним
 * отступом (3 × 58 + 63,33). Область — шапка до 478 (строки с 481,33 — в истории SortSheet).
 */
export const TwoLineTitle9320: Story = {
  name: 'Заголовок в 2 строки (9320)',
  tags: ['visual'],
  args: {
    title: 'Какие товары показать сначала',
    children: <div aria-hidden className="h-[237.33px]" />,
  },
  parameters: {
    visual: {
      ref: '9320',
      region: { x: 0, y: 367.33, width: 390, height: 478 - 367.33 },
      masks: [{ x: 0, y: 367.33, width: 390, height: 3, reason: BACKDROP_REASON }],
    } satisfies VisualParams,
  },
};

/**
 * Длинное содержимое упирается в предел высоты (72 % вьюпорта, как у «Категорий» 9315) и
 * прокручивается внутри шторки вместе с шапкой.
 */
export const LongContent: Story = {
  name: 'Длинное содержимое',
  args: {
    title: 'Категории',
    subtitle: 'Можно выбрать несколько',
    subtitleVariant: 'hint',
    children: (
      <div className="flex flex-col gap-9 pb-16">
        {Array.from({ length: 14 }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: статичные данные истории
          <div key={index} className="h-58 rounded-choice-chip bg-surface" />
        ))}
      </div>
    ),
  },
};

/** Без подзаголовка — заголовок и сразу содержимое (как у шторки сортировки). */
export const TitleOnly: Story = {
  name: 'Без подзаголовка',
  args: {
    title: 'Какие товары показать сначала',
    children: <div className="h-120 rounded-20 bg-surface" />,
  },
};
