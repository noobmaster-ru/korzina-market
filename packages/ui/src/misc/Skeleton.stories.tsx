// Истории Skeleton (§12.1, §12.7). Скриншотов загрузки нет — у скелетонов загрузки сверки нет,
// места и размеры — из замеров экранов, где такой скелетон встанет: фото карточки сетки
// 180×219,33 (r16, §12.5 «Список»), круг 44 (IconButton), плитка главной 118,67×142,33 (r16).
// В Storybook шиммер анимирован; харнесс снимает с reduced motion — статично.
// Заглушка «нет картинки» на эталонах есть — миниатюры подкатегорий без фото [9299, 9298]:
// ровная плашка 64×64 r16 цвета #DDE1E8 (токен `placeholder` #DCE1E8, Δ1) без иконки; эти места
// сверяются (ревью 2.2: раньше историй с ref не было).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { Skeleton } from './Skeleton.tsx';

const meta = {
  title: 'Misc/Skeleton',
  component: Skeleton,
  args: { variant: 'loading', shape: 'rect' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['loading', 'placeholder'] },
    shape: { control: 'inline-radio', options: ['rect', 'circle'] },
  },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Загрузка фото карточки: место фото 9300 — 10–190 × 80,67–300 (180×219,33, r16). */
export const LoadingPhoto: Story = {
  name: 'Загрузка, фото карточки',
  args: { className: 'h-[219.33px] w-180 rounded-16' },
  parameters: { visual: { place: { x: 10, y: 80.67 } } satisfies VisualParams },
};

/** Загрузка круга 44 (кнопка шапки, §12.6) — `shape="circle"`. */
export const LoadingCircle: Story = {
  name: 'Загрузка, круг 44',
  args: { shape: 'circle', className: 'size-44' },
  parameters: { visual: { place: { x: 10, y: 15.33 } } satisfies VisualParams },
};

/** Загрузка плитки главной: 10–128,67 × 365–507,33 (§12.5, r16). */
export const LoadingTile: Story = {
  name: 'Загрузка, плитка',
  args: { className: 'h-[142.33px] w-[118.67px] rounded-16' },
  parameters: { visual: { place: { x: 10, y: 365 } } satisfies VisualParams },
};

/**
 * Заглушка «нет картинки» (§12.1 `placeholder`): статичная заливка #DCE1E8 без иконки — так на
 * 9298/9299 (миниатюры без фото). С подписью это изображение (role="img"). Размер фото карточки
 * здесь — пример места, заглушки фото товара на скриншотах нет [уточнить].
 */
export const PlaceholderPhoto: Story = {
  name: 'Нет картинки, фото карточки',
  args: {
    variant: 'placeholder',
    'aria-label': 'Рубашка',
    className: 'h-[219.33px] w-180 rounded-16',
  },
  parameters: { visual: { place: { x: 10, y: 80.67 } } satisfies VisualParams },
};

/**
 * Миниатюра подкатегории без фото [9299 «Большие размеры»]: 32,67–96,67 × 315,67–379,67 на белой
 * карточке-списке (#FFFFFE). Скругление r16 (профиль угла 9298: r ≈16). Область — плашка ± 4.
 */
function thumbVisual(ref: string, y: number): VisualParams {
  return {
    ref,
    place: { x: 32.67, y },
    region: { x: 28.67, y: y - 4, width: 72, height: 72 },
  };
}

const THUMB_ARGS = { variant: 'placeholder', className: 'size-64 rounded-16' } as const;

export const PlaceholderThumb9299Large: Story = {
  name: 'Нет картинки, миниатюра «Большие размеры» (9299)',
  tags: ['visual'],
  args: THUMB_ARGS,
  parameters: { frame: { background: 'white' }, visual: thumbVisual('9299', 315.67) },
};

/** [9299 «Нижнее белье»]: 32,67–96,67 × 393,67–457,67. */
export const PlaceholderThumb9299Underwear: Story = {
  name: 'Нет картинки, миниатюра «Нижнее белье» (9299)',
  tags: ['visual'],
  args: THUMB_ARGS,
  parameters: { frame: { background: 'white' }, visual: thumbVisual('9299', 393.67) },
};

/** [9298, прокручено на 72,67]: 32,67–96,67 × 165–229 на экране. */
export const PlaceholderThumb9298: Story = {
  name: 'Нет картинки, миниатюра (9298)',
  tags: ['visual'],
  args: THUMB_ARGS,
  parameters: { frame: { background: 'white' }, visual: thumbVisual('9298', 165) },
};
