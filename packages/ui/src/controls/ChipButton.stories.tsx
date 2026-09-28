// Истории ChipButton (§12.7): каждый чип шторки «Категории» [9315], который виден на эталоне, —
// история со сверкой. Выбранный чип — [ждём скрин], disabled и нажатие — без тега `visual`.
// Фон кадра — поверхность шторки вокруг чипов (замер 9315, см. SHEET_FRAME).
//
// Остаточные расхождения (p95 0,67–0,75): текст и контур чипа совпадают в пределах 1 device px;
// у ряда 1 верхняя кайма эталона над правой частью чипа (x 161–175) слабее порога границ, у нас —
// видна; во внутреннем углу справа снизу стык цветов каймы по сторонам даёт 1–2 одиночные точки.
// Всё, что просвечивает сквозь шторку, закрыто масками GHOST. В шести историях (Мужчинам, Одежда
// для детей, Обувь, Сумки, Головные уборы, Текстиль) маска вместе с поясом 2 px заходит на угол
// или кайму чипа — буква списка лежит прямо на них; эти углы и кайма сверяются без масок
// в «Новый Год» и «Женщинам» (форма и кайма у всех чипов одни). Цвет заливки ±2–3 уровня: на
// 9315 заливка неоднородна (сквозь полупрозрачную шторку и чипы видно список), градиент — подбор.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { ChipButton } from './ChipButton.tsx';

const meta = {
  title: 'Controls/ChipButton',
  component: ChipButton,
  args: { children: 'Новый Год', pressed: false },
} satisfies Meta<typeof ChipButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Шторка «Категории» [9315] вокруг чипов (x 3, вне теней): #F7F8F8 на 230, #F2F4F6 на 360,
 * #EFF1F4 на 500, #EDF0F3 на 600, #EAECF0 на 640. Это светлее `gradient-sheet` §12.1: сквозь
 * шторку просвечивает список поставщиков. Шторку рисует BottomSheet, здесь — её замер.
 */
const SHEET_FRAME = {
  background:
    'linear-gradient(180deg, #F7F8F8 230px, #F2F4F6 360px, #EFF1F4 500px, #EDF0F3 600px, #EAECF0 640px)',
} satisfies FrameParams;

/** Колонки сетки: 19–190,67 и 199,67–371 (171,5 из §12.5 на сетке device px). */
const COLUMNS = [
  { x: 19, width: 171.67 },
  { x: 199.67, width: 171.33 },
] as const;

/**
 * Чип в колонке `col` ряда с верхом `y` и высотой `height` (для области: высоту чипа кадр не
 * задаёт — чип сверяется со своей естественной высотой, 58 или 60 при двух строках; ряд 60
 * у однострочного соседа задаёт сетка, в истории — `h-60`). Область — чип с запасом 5 px
 * (слева у первой колонки — 5, между колонками — середина зазора 9 не задевает соседа:
 * сосед начинается через 9 px, тень соседа — за краем области).
 */
function chipVisual(col: 0 | 1, y: number, height = 58, masks: Mask[] = []): VisualParams {
  const { x, width } = COLUMNS[col];
  return {
    ref: '9315',
    place: { x, y, width },
    region: { x: x - 4, y: y - 4, width: width + 8, height: height + 8 },
    ...(masks.length > 0 ? { masks } : {}),
  };
}

type Mask = NonNullable<VisualParams['masks']>[number];

/**
 * Шторка на 9315 полупрозрачная: сквозь неё и сквозь край чипов просвечивает список поставщиков
 * (текст «САДОВОД», «Salmon! Женская», аватары, сердца строк). В истории списка под шторкой нет.
 * Рамки — скопления точек «только эталон» на карте границ (замер по edges.png).
 */
const GHOST = 'Список поставщиков просвечивает сквозь шторку (9315): в истории его нет';

const ghost = (x: number, y: number, width: number, height: number): Mask => ({
  x,
  y,
  width,
  height,
  reason: GHOST,
});

// ── Ряд 1: 319,67–377,67 ───────────────────────────────────────────────────────────────────

export const NewYear9315: Story = {
  name: 'Новый Год (9315)',
  tags: ['visual'],
  parameters: {
    frame: SHEET_FRAME,
    // Справа в зазоре — буква строки списка (192,33–196 × 336,33–348,33).
    visual: chipVisual(0, 319.67, 58, [ghost(192, 336, 2.67, 12.67)]),
  },
};

export const Women9315: Story = {
  name: 'Женщинам (9315)',
  tags: ['visual'],
  args: { children: 'Женщинам' },
  parameters: { frame: SHEET_FRAME, visual: chipVisual(1, 319.67) },
};

// ── Ряд 2: 386,67–446,67 — 60, «Одежда для детей» в две строки ──────────────────────────────

/**
 * «Мужчинам» [9315]: одна строка, но чип 60, как двухстрочный сосед по ряду (ячейки сетки
 * тянутся по ряду). В истории высота ряда задана снаружи (`h-60`), как её задаст сетка шторки.
 */
export const Men9315: Story = {
  name: 'Мужчинам, ряд 60 (9315)',
  tags: ['visual'],
  args: { children: 'Мужчинам', className: 'h-60' },
  parameters: {
    frame: SHEET_FRAME,
    // «А» из названия поставщика у правого нижнего угла и строка текста в зазоре под чипом.
    visual: chipVisual(0, 386.67, 60, [
      ghost(183.67, 435.67, 7.67, 9.33),
      ghost(107.33, 449.67, 87.33, 1),
    ]),
  },
};

/** «Одежда для детей» [9315]: перенос на «детей», базовые линии 413,8 / 429,67 (lh 16). */
export const Kids9315: Story = {
  name: 'Одежда для детей, 2 строки (9315)',
  tags: ['visual'],
  args: { children: 'Одежда для детей' },
  parameters: {
    frame: SHEET_FRAME,
    // Буква у левого нижнего угла и сердце строки списка в зазоре под чипом.
    visual: chipVisual(1, 386.67, 60, [
      ghost(195.67, 431.67, 12, 13.33),
      ghost(333.67, 447, 21, 3.67),
    ]),
  },
};

/**
 * Ряд 2 целиком в сетке, как у CategoryPickerSheet (две колонки 171,67 / 171,33, зазор 9, ячейки —
 * flex): высоту 60 обоим чипам даёт двухстрочный «Одежда для детей», у «Мужчинам» высота
 * не задана. Проверяет, что двухстрочный чип — ровно 60 (ревью 2.2: с py-14 был 62).
 */
export const Row2Grid9315: Story = {
  name: 'Ряд 2 в сетке (9315)',
  tags: ['visual'],
  render: () => (
    <ul className="grid grid-cols-[171.67px_171.33px] gap-9">
      <li className="flex">
        <ChipButton pressed={false}>Мужчинам</ChipButton>
      </li>
      <li className="flex">
        <ChipButton pressed={false}>Одежда для детей</ChipButton>
      </li>
    </ul>
  ),
  parameters: {
    frame: SHEET_FRAME,
    visual: {
      ref: '9315',
      place: { x: 19, y: 386.67, width: 352 },
      region: { x: 15, y: 382.67, width: 360, height: 68 },
      masks: [
        ghost(183.67, 435.67, 7.67, 9.33),
        ghost(107.33, 449.67, 87.33, 1),
        ghost(195.67, 431.67, 12, 13.33),
        ghost(333.67, 447, 21, 3.67),
      ],
    },
  },
};

// ── Ряд 3: 455,67–513,67 ───────────────────────────────────────────────────────────────────

export const Shoes9315: Story = {
  name: 'Обувь (9315)',
  tags: ['visual'],
  args: { children: 'Обувь' },
  parameters: {
    frame: SHEET_FRAME,
    // «САДОВОД» в зазоре над чипом; «Д» заходит на правый верхний угол.
    visual: chipVisual(0, 455.67, 58, [
      ghost(107.33, 451.67, 65, 3.67),
      ghost(172.33, 451.67, 22.33, 13.33),
    ]),
  },
};

export const Bags9315: Story = {
  name: 'Сумки (9315)',
  tags: ['visual'],
  args: { children: 'Сумки' },
  parameters: {
    frame: SHEET_FRAME,
    // Буква «САДОВОД» в зазоре слева и сердце строки списка у правого верхнего угла.
    visual: chipVisual(1, 455.67, 58, [
      ghost(195.67, 451.67, 3, 13.67),
      ghost(334, 451.67, 28, 9.67),
    ]),
  },
};

// ── Ряд 4: 522,67–580,67 ───────────────────────────────────────────────────────────────────

export const Hats9315: Story = {
  name: 'Головные уборы (9315)',
  tags: ['visual'],
  args: { children: 'Головные уборы' },
  parameters: {
    frame: SHEET_FRAME,
    // Низ аватара строки списка под чипом (581,33) и буква у правого верхнего угла.
    visual: chipVisual(0, 522.67, 58, [
      ghost(36.67, 581, 66, 1.33),
      ghost(180.67, 524, 10.33, 12.67),
    ]),
  },
};

export const Textile9315: Story = {
  name: 'Текстиль (9315)',
  tags: ['visual'],
  args: { children: 'Текстиль' },
  parameters: {
    frame: SHEET_FRAME,
    // «Ж» («Salmon! Женская») в зазоре слева, заходит на левый верхний угол.
    visual: chipVisual(1, 522.67, 58, [ghost(195.67, 527.67, 10, 13.67)]),
  },
};

// ── Ряд 5: с 589,67, низ под нав-баром (его белая рамка — с 628,67) ───────────────────────────

/** Область ряда 5 — до 625,67: верх чипа и текст, без края нав-бара и его тени. */
function row5Visual(col: 0 | 1, masks: Mask[] = []): VisualParams {
  const base = chipVisual(col, 589.67, 58, masks);
  const { x, width } = COLUMNS[col];
  return { ...base, region: { x: x - 4, y: 585.67, width: width + 8, height: 40 } };
}

export const Accessories9315: Story = {
  name: 'Аксессуары, верх (9315)',
  tags: ['visual'],
  args: { children: 'Аксессуары' },
  parameters: { frame: SHEET_FRAME, visual: row5Visual(0) },
};

export const Toys9315: Story = {
  name: 'Игрушки, верх (9315)',
  tags: ['visual'],
  args: { children: 'Игрушки' },
  parameters: {
    frame: SHEET_FRAME,
    // Сердце строки списка просвечивает у правого верхнего угла (339–362,33 × 591,33–595,33).
    visual: row5Visual(1, [ghost(338.67, 591, 24, 4.67)]),
  },
};

// ── Состояния без скриншота ───────────────────────────────────────────────────────────────

/**
 * [ждём скрин] Выбранный чип (§12.7): на 9315 ничего не выбрано. Минимально на токенах —
 * кайма `accent`, текст `accent-text` [уточнить].
 */
export const Selected: Story = {
  name: 'Выбран [ждём скрин]',
  args: { pressed: true },
  parameters: { frame: SHEET_FRAME, visual: { place: { x: 19, y: 319.67, width: 171.67 } } },
};

/** [уточнить] Скриншота нет (§12.7): текст `icon-muted`, нажатие отключено. */
export const Disabled: Story = {
  name: 'Недоступен',
  args: { disabled: true },
  parameters: { frame: SHEET_FRAME, visual: { place: { x: 19, y: 319.67, width: 171.67 } } },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажат',
  args: { className: 'scale-97 brightness-96' },
  parameters: { frame: SHEET_FRAME, visual: { place: { x: 19, y: 319.67, width: 171.67 } } },
};
