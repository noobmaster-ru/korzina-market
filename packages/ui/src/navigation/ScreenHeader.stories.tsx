// Истории ScreenHeader (§12.7): A — 9300, 9318 (с сортировкой), 9314 (без действия),
// 9299 (строка под поиском) и 9298 (та же строка, экран прокручен на 72,67); B — 9301;
// C — 9305, 9327 («Настройки»), 9306 (FAQ) и PageSubtitle под ним. На 9315 шапка под
// подложкой шторки, на 9302/9307–9313/9316 уехала за верх кадра, у 9317 шапки нет.
// Тексты — как на эталонах (заголовки — контент: категории, товар; «Настройки», «FAQ» —
// TEXTS.md), подпись кнопки — «Назад».
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowUpDown, Heart } from 'lucide-react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { IconButton } from '../controls/IconButton.tsx';
import { PageSubtitle, ScreenHeader } from './ScreenHeader.tsx';

const meta = {
  title: 'Navigation/ScreenHeader',
  component: ScreenHeader,
  args: { variant: 'A', title: 'Поставщики', backLabel: 'Назад' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['A', 'B', 'C'] },
    action: { control: false },
  },
} satisfies Meta<typeof ScreenHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

const SORT = <IconButton icon={ArrowUpDown} aria-label="Сортировка" />;
const FAVORITE = <IconButton icon={Heart} aria-label="Добавить в избранное" />;

/**
 * Строка 44 во всю ширину, стоит на `y`; область — строка с запасом 6 px (у кругов 44 ниже —
 * тень `shadow-control`, как в историях IconButton).
 */
function rowVisual(ref: string, y: number): VisualParams {
  return {
    ref,
    place: { x: 0, y, width: 390 },
    region: { x: 4, y: y - 6, width: 382, height: 56.67 },
  };
}

/**
 * A, список «Блузки и рубашки» [9300], §12.5: круги 15,33–59,33 (слева 10, справа 12),
 * заголовок через 8 от круга, cap 29,33–45. Остаток p95 0,67–0,75 у всех A: при 22,5px ширина
 * совпала, а глифы на 0,33 выше эталона по верху и низу (кегль шире/выше iOS не делится).
 */
export const ListWithSort9300: Story = {
  name: 'A: список с сортировкой (9300)',
  tags: ['visual'],
  args: { title: 'Блузки и рубашки', action: SORT },
  parameters: { visual: rowVisual('9300', 15.33) },
};

/** A, «Акции» [9318]: как 9300. */
export const Promo9318: Story = {
  name: 'A: «Акции» с сортировкой (9318)',
  tags: ['visual'],
  args: { title: 'Акции', action: SORT },
  parameters: { visual: rowVisual('9318', 15.33) },
};

/** A, «Поставщики» [9314]: действия справа нет. */
export const Suppliers9314: Story = {
  name: 'A: «Поставщики» (9314)',
  tags: ['visual'],
  args: { title: 'Поставщики' },
  parameters: { visual: rowVisual('9314', 15.33) },
};

/**
 * A, категория «Женщинам» [9299], §12.5: строка под поиском на 76,33–120,33. Сверху в области —
 * тень поля поиска (его нет в истории): цвет p95 14 — это она, границ в ней нет.
 */
export const Category9299: Story = {
  name: 'A: категория под поиском (9299)',
  tags: ['visual'],
  args: { title: 'Женщинам' },
  parameters: { visual: rowVisual('9299', 76.33) },
};

/**
 * A, категория «Мужчинам» [9298]: экран прокручен на 72,67 (манифест), строка — на 3,67.
 * Область начинается с верха кадра.
 */
export const CategoryScrolled9298: Story = {
  name: 'A: категория, прокручено (9298)',
  tags: ['visual'],
  args: { title: 'Мужчинам' },
  parameters: {
    visual: {
      ref: '9298',
      place: { x: 0, y: 3.67, width: 390 },
      region: { x: 4, y: 0, width: 382, height: 54.33 },
    } satisfies VisualParams,
  },
};

/**
 * B, товар «Рубашка» [9301], §12.5: круги 15,33–59,33 (10 и 334), заголовок по центру экрана:
 * «Рубашка» 153,67–236,67.
 */
export const Product9301: Story = {
  name: 'B: товар (9301)',
  tags: ['visual'],
  args: { variant: 'B', title: 'Рубашка', action: FAVORITE },
  parameters: { visual: rowVisual('9301', 15.33) },
};

/** Строка C: круг 42 в (16; 20), заголовок по центру; область — строка с запасом 6 px. */
function pageVisual(ref: string): VisualParams {
  return {
    ref,
    place: { x: 0, y: 20, width: 390 },
    region: { x: 10, y: 14, width: 370, height: 54.67 },
  };
}

/**
 * C, «Настройки» [9305], §12.5: cap заголовка 31–51. Остаток p95 0,67: трекинг −0,017em
 * сводит ширину слова, отдельные глифы («й», «к») расходятся на 0,33–0,67.
 */
export const Settings9305: Story = {
  name: 'C: «Настройки» (9305)',
  tags: ['visual'],
  args: { variant: 'C', title: 'Настройки' },
  parameters: { visual: pageVisual('9305') },
};

/** C, «Настройки» без доступа [9327]: шапка как 9305. */
export const Settings9327: Story = {
  name: 'C: «Настройки» без доступа (9327)',
  tags: ['visual'],
  args: { variant: 'C', title: 'Настройки' },
  parameters: { visual: pageVisual('9327') },
};

/** C, «FAQ» [9306]: шапка как у «Настроек». */
export const Faq9306: Story = {
  name: 'C: «FAQ» (9306)',
  tags: ['visual'],
  args: { variant: 'C', title: 'FAQ' },
  parameters: { visual: pageVisual('9306') },
};

/**
 * PageSubtitle [9306], §12.5: две строки по центру, базовые линии 90 / 109, строки 32–357,67 —
 * блок 16–374 (поля 16). Первая строчная коробка — с 75,33 (базовая линия 90 при lh 19).
 */
export const Subtitle9306: Story = {
  name: 'PageSubtitle (9306)',
  tags: ['visual'],
  render: () => <PageSubtitle>Короткие ответы о каталоге, поставщиках и подписке.</PageSubtitle>,
  parameters: {
    visual: {
      ref: '9306',
      place: { x: 16, y: 75.33, width: 358 },
      region: { x: 26, y: 74, width: 338, height: 42 },
    } satisfies VisualParams,
  },
};

/** Длинный заголовок A: обрезается в 1 строку с «…» до кнопки справа (§12.3 `title-lg`). */
export const LongTitle: Story = {
  name: 'A: длинный заголовок',
  args: { title: 'Косметика и парфюмерия для всей семьи', action: SORT },
  parameters: { visual: { place: { x: 0, y: 15.33, width: 390 } } satisfies VisualParams },
};

/** Длинный заголовок B: обрезается симметрично, центр остаётся на 195 (§12.3 `title-sm`). */
export const LongTitleCentered: Story = {
  name: 'B: длинный заголовок',
  args: { variant: 'B', title: 'Мужской спортивный костюм оверсайз', action: FAVORITE },
  parameters: { visual: { place: { x: 0, y: 15.33, width: 390 } } satisfies VisualParams },
};
