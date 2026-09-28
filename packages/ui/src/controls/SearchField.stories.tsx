// Истории SearchField (§12.7): обычное поле — каталог 9297 и 9328, категория 9299, избранное
// 9295, 9321 (316 + сортировка справа) и 9322 (во всю ширину); hero — синий хедер 9294, 9326,
// 9319 (введён текст, открыта клавиатура) и свернутый хедер 9325. На 9298 поле уехало за верх
// кадра (прокрутка 72,67), на 9303/9315/9320 его закрывает подложка шторки.
// Тексты — TEXTS.md: «Поиск», «Найти в избранном».
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { SearchField } from './SearchField.tsx';

const meta = {
  title: 'Controls/SearchField',
  component: SearchField,
  args: { placeholder: 'Поиск' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['default', 'hero'] },
  },
} satisfies Meta<typeof SearchField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Синий хедер вокруг hero-поля: `brand-blue` (замер 9294 под полем — #0A80FB). */
const HERO_FRAME = { background: 'var(--color-brand-blue)' } satisfies FrameParams;

/**
 * Обычное поле: рамка 52,33 с запасом 6 px сверху и по бокам; снизу — 6 px под белой рамкой,
 * где уже лежит тень `shadow-input`.
 */
function fieldVisual(ref: string, x: number, y: number, width: number): VisualParams {
  return {
    ref,
    place: { x, y, width },
    region: { x: x - 6, y: y - 6, width: width + 12, height: 64.33 },
  };
}

/**
 * Каталог [9297], §12.5: поле 12–378 × 16–68,33 (поля 12).
 * Остаток (p95 0,67, в допуске 98,9 %): скругление эталона ≈19 против `r-20` — точки
 * «только эталон» у верхних углов; цвет p95 4 — градиент страницы вокруг поля.
 */
export const Catalog9297: Story = {
  name: 'Каталог (9297)',
  tags: ['visual'],
  parameters: { visual: fieldVisual('9297', 12, 16, 366) },
};

/** Каталог без подписки [9328]: поле то же, что на 9297 (манифест сравнивает только его). */
export const Catalog9328: Story = {
  name: 'Каталог без подписки (9328)',
  tags: ['visual'],
  parameters: { visual: fieldVisual('9328', 12, 16, 366) },
};

/** Категория [9299], §12.5: поле 10–380 × 10–62,33. */
export const Category9299: Story = {
  name: 'Категория (9299)',
  tags: ['visual'],
  parameters: { visual: fieldVisual('9299', 10, 10, 370) },
};

/**
 * Избранное [9295], §12.5: поле 10–326 (316) × 10–62,33, справа — IconButton сортировки
 * (336–380): область кончается на 332, до его тени. Цвет p95 7 — не поле, а страница справа:
 * на эталоне туда ложится тень кнопки сортировки.
 */
export const Favorites9295: Story = {
  name: 'Избранное, 316 (9295)',
  tags: ['visual'],
  args: { placeholder: 'Найти в избранном' },
  parameters: { visual: fieldVisual('9295', 10, 10, 316) },
};

/** Избранное, товары [9321]: как 9295. */
export const Favorites9321: Story = {
  name: 'Избранное, 316 (9321)',
  tags: ['visual'],
  args: { placeholder: 'Найти в избранном' },
  parameters: { visual: fieldVisual('9321', 10, 10, 316) },
};

/** Избранное, поставщики [9322]: сортировки нет, поле во всю ширину — 10–380 (370). */
export const Favorites9322: Story = {
  name: 'Избранное, 370 (9322)',
  tags: ['visual'],
  args: { placeholder: 'Найти в избранном' },
  parameters: { visual: fieldVisual('9322', 10, 10, 370) },
};

/**
 * Hero: поле 358×60 с запасом 6 px. Над полем до 64,67 — декор хедера (маска манифеста),
 * под полем — ровный brand-blue до 137.
 */
function heroVisual(ref: string, y = 65): VisualParams {
  return {
    ref,
    place: { x: 16, y, width: 358 },
    region: { x: 10, y: y - 6, width: 370, height: 72 },
  };
}

/** Главная [9294], §12.5: поиск 65–125 (358×60), поля 16. */
export const Hero9294: Story = {
  name: 'Hero (9294)',
  tags: ['visual'],
  args: { variant: 'hero' },
  parameters: { frame: HERO_FRAME, visual: heroVisual('9294') },
};

/** Главная без подписки [9326]: хедер как 9294. */
export const Hero9326: Story = {
  name: 'Hero (9326)',
  tags: ['visual'],
  args: { variant: 'hero' },
  parameters: { frame: HERO_FRAME, visual: heroVisual('9326') },
};

/**
 * Поиск на главной [9319]: введено «Штаны» (`text-primary`), клавиатура открыта — поле над
 * ней, сравнивается как есть. Курсор после текста закрыт маской манифеста.
 */
export const HeroFilled9319: Story = {
  name: 'Hero, введён текст (9319)',
  tags: ['visual'],
  args: { variant: 'hero', defaultValue: 'Штаны' },
  parameters: { frame: HERO_FRAME, visual: heroVisual('9319') },
};

/**
 * Свернутый хедер [9325]: поле закреплено на 13,67 (§12.5). Декор над полем и под ним —
 * маски манифеста эталона. Остаток p95 0,67: на эталоне край поля на 0,33 выше (13,4–73,33),
 * текст — на тех же местах.
 */
export const HeroCollapsed9325: Story = {
  name: 'Hero, хедер свернут (9325)',
  tags: ['visual'],
  args: { variant: 'hero' },
  parameters: {
    frame: HERO_FRAME,
    visual: {
      ref: '9325',
      place: { x: 16, y: 13.67, width: 358 },
      region: { x: 10, y: 7.67, width: 370, height: 72 },
    } satisfies VisualParams,
  },
};

/** Введённый текст в обычном поле (скриншота нет, цвет — как на 9319). */
export const Filled: Story = {
  name: 'Введён текст',
  args: { defaultValue: 'Рубашка' },
  parameters: { visual: { place: { x: 12, y: 16, width: 366 } } satisfies VisualParams },
};

/** [уточнить] Скриншота нет (§12.7): текст и плейсхолдер `icon-muted`, ввод недоступен. */
export const Disabled: Story = {
  name: 'Недоступно',
  args: { disabled: true },
  parameters: { visual: { place: { x: 12, y: 16, width: 366 } } satisfies VisualParams },
};
