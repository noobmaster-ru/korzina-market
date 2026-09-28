// Истории LabelChip: метки секций товара [9302] и «Категории» в FilterCard [9314].
// На 9301 «ОПИСАНИЕ» уходит под нав-бар (нижний край кадра) — без сверки.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { LabelChip } from './LabelChip.tsx';

const meta = {
  title: 'Misc/LabelChip',
  component: LabelChip,
  args: { variant: 'default', children: 'ОПИСАНИЕ' },
  argTypes: { variant: { control: 'inline-radio', options: ['default', 'accent'] } },
} satisfies Meta<typeof LabelChip>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Фон SectionCard у метки — замер 9302 справа от чипа (x 150–200): у верха карточки темнее,
 * к низу светлее. Край чипа контрастен всего на 4–10 уровней, поэтому фон повторён по
 * вертикали, иначе край то пропадает, то появляется у порога Собеля.
 */
const DESCRIPTION_FRAME = {
  background: 'linear-gradient(180deg, #FBFCFC 254px, #FDFDFE 266px, #FEFEFE 295px)',
} satisfies FrameParams;
const SUPPLIER_FRAME = {
  background: 'linear-gradient(180deg, #FBFCFC 392px, #FCFDFD 410px, #FDFDFE 430px)',
} satisfies FrameParams;

/**
 * Контур метки на 9302 — перепад 4–10 уровней к фону карточки, у порога Собеля (≈7,5), а на
 * эталоне ещё и шум градиента ±2 уровня (дизеринг iOS): длинные верхний и нижний края рвутся на
 * куски, и в кадре их точек больше, чем на эталоне. Эти края закрыты масками (полосы по 6 px),
 * торцы — скругления, по которым видна ширина метки, — сверяются метрикой (ревью 2.2: раньше
 * были закрыты и они). Без масок «ПОСТАВЩИК» проходит у порога (кадр→эталон 95,1 %), «ОПИСАНИЕ»
 * — нет (88,3 %). Высоту контура сверил `measure row/col --tol 0` по кадру и эталону:
 * «ОПИСАНИЕ» — x 31–139,33 (эталон 31–139,67), y 266,33–296,33 (так же); «ПОСТАВЩИК» —
 * x 31–150,33 (150,67), y 394–424.
 */
function outlineMasks(x: number, y: number, width: number): NonNullable<VisualParams['masks']> {
  const reason = (part: string) =>
    `Контур метки (${part}): перепад 4–10 уровней, у порога Собеля; на эталоне край рвётся ` +
    'шумом градиента — геометрия сверена measure row/col --tol 0 (в описании истории)';
  return [
    { x: x - 4, y: y - 4, width: width + 8, height: 6, reason: reason('верх') },
    { x: x - 4, y: y + 28, width: width + 8, height: 6, reason: reason('низ') },
  ];
}

/** «ОПИСАНИЕ» [9302]: 31–139,67 × 266,33–296,33; область — с запасом 4 px. */
export const Description9302: Story = {
  name: 'ОПИСАНИЕ (9302)',
  tags: ['visual'],
  parameters: {
    frame: DESCRIPTION_FRAME,
    visual: {
      ref: '9302',
      place: { x: 31, y: 266.33 },
      region: { x: 27, y: 262.33, width: 116.67, height: 38 },
      masks: outlineMasks(31, 266.33, 108.67),
    } satisfies VisualParams,
  },
};

/** «ПОСТАВЩИК» [9302]: 31–150,67 × 394–424. */
export const Supplier9302: Story = {
  name: 'ПОСТАВЩИК (9302)',
  tags: ['visual'],
  args: { children: 'ПОСТАВЩИК' },
  parameters: {
    frame: SUPPLIER_FRAME,
    visual: {
      ref: '9302',
      place: { x: 31, y: 394 },
      region: { x: 27, y: 390, width: 127.67, height: 38 },
      masks: outlineMasks(31, 394, 119.67),
    } satisfies VisualParams,
  },
};

/** Фон FilterCard у чипа (`gradient-filter-card`), замер 9314 (20; 100) — #FBFDFE. */
const FILTER_FRAME = { background: '#FBFDFE' } satisfies FrameParams;

/**
 * «Категории» [9314]: 25–116,67 × 87,67–113,67. Край чипа почти не виден (перепад 1–3
 * уровня), сверка держится на тексте.
 */
export const Categories9314: Story = {
  name: 'Категории, accent (9314)',
  tags: ['visual'],
  args: { variant: 'accent', children: 'Категории' },
  parameters: {
    frame: FILTER_FRAME,
    visual: {
      ref: '9314',
      place: { x: 25, y: 87.67 },
      region: { x: 21, y: 83.67, width: 99.67, height: 34 },
    } satisfies VisualParams,
  },
};
