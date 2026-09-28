// Истории FavoriteButton (§12.7): каждое сердце, которое видно на эталонах целиком, — история
// со сверкой. Список поставщиков — на белом фоне карточки-списка; сердца на фото — поверх
// вырезки фото из эталона (visual/fixtures-manifest/primitives-controls.ts), из которой диск
// круга эталона стёрт (заливка по соседям): со скрытой кнопкой истории на фото дают FAIL
// (контроль ревью 2.2 — p95 11–62 px), а цвет стекла сравнивается со стеклом эталона над фото,
// а не со стеклом поверх впечатанного круга. Нажатие и disabled — без тега.
//
// Остаточные расхождения (review.png и карты расстояний просмотрены):
// - список (9314/9316): p95 0,33 — глиф и круг совпадают, max ≈1,4 — одиночные точки на слабом
//   верхнем крае белого круга на белой карточке;
// - список в избранном (9322): p95 0,33, кадр→эталон ≈98 %; заливка — 155deg по замеру
//   (JSDoc токена `favorite-btn-active`), цвет p99 ≈13 — свечение под кругом;
// - на фото и стекле: p95 0,33–0,94. Круг, рамка и фаска совпадают; внутренность круга под
//   масками «сквозь стекло» (на эталоне сквозь подложку видно фото, в фикстуре на его месте —
//   гладкая заливка). Цвет p99 до ≈40 у пёстрых фото (9300-2, 9318-1) — та же фактура сквозь
//   стекло; у ровных фото — 10–16;
// - «в избранном» на фото (9321): кольцо 4 px эталона не стёрто (сквозь него видно фото) —
//   кольцо и розовое свечение в кадре двойные, отсюда цвет p99 35–43.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { HEART_SEE_THROUGH, heartSeeThroughMasks } from '../_fixtures/masks.ts';
import { FavoriteButton, type FavoriteButtonProps } from './FavoriteButton.tsx';

const meta = {
  title: 'Controls/FavoriteButton',
  component: FavoriteButton,
  args: { 'aria-label': 'В избранное', pressed: false, variant: 'list' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['list', 'photo', 'glass'] },
  },
} satisfies Meta<typeof FavoriteButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Карточка-список поставщиков белая (замер #FEFEFE вокруг кнопок, 9314/9316/9322). */
const LIST_FRAME = { background: 'white' } as const;

/**
 * Круг Ø42 списка в x 323–365 (§12.5: «в 15 от правого края» карточки 10–380), верх круга —
 * `y`. Область — круг ± 6 (в избранном ± 7: кольцо 4 px).
 */
function listVisual(ref: string, y: number, pressed = false): VisualParams {
  const pad = pressed ? 7 : 6;
  return {
    ref,
    place: { x: 323, y },
    region: { x: 323 - pad, y: y - pad, width: 42 + 2 * pad, height: 42 + 2 * pad },
  };
}

/** Запас вырезки фото вокруг круга (фикстура — круг ± 8). */
const CROP = 8;

/** Вырезка фото из эталона под кнопкой: кнопка — в (8; 8) от угла вырезки. */
function OnPhoto({
  fixture,
  side,
  children,
}: {
  fixture: string;
  side: number;
  children: ReactNode;
}) {
  return (
    <div
      className="relative"
      style={{
        width: side,
        height: side,
        background: `url(/fixtures/${fixture}.png) 0 0 / 100% 100% no-repeat`,
      }}
    >
      <div className="absolute top-8 left-8 flex">{children}</div>
    </div>
  );
}

/** Причина масок «сквозь круг» (общая с историями карточек — src/_fixtures/masks.ts). */
const SEE_THROUGH = HEART_SEE_THROUGH;

/**
 * Круг на фото: левый верхний угол круга (x; y), Ø `size`. Область — круг ± 4 (с кольцом ± 6).
 * Незалитому ♡ добавляются маски «сквозь круг».
 */
function photoVisual(
  ref: string,
  x: number,
  y: number,
  size: number,
  pressed = false,
): VisualParams {
  const pad = pressed ? 6 : 4;
  return {
    ref,
    place: { x: x - CROP, y: y - CROP },
    region: { x: x - pad, y: y - pad, width: size + 2 * pad, height: size + 2 * pad },
    ...(pressed ? {} : { masks: heartSeeThroughMasks(x, y, size) }),
  };
}

const PHOTO = 35.67;
const GLASS = 30;

const photo = (fixture: string) => (args: FavoriteButtonProps) => (
  <OnPhoto fixture={fixture} side={PHOTO + 2 * CROP}>
    <FavoriteButton {...args} />
  </OnPhoto>
);

const glass = (fixture: string) => (args: FavoriteButtonProps) => (
  <OnPhoto fixture={fixture} side={GLASS + 2 * CROP}>
    <FavoriteButton {...args} />
  </OnPhoto>
);

// ── Список поставщиков, Ø42 ────────────────────────────────────────────────────────────────
// 9314: верх кругов 237,33 / 334,33 / 430,33 / 526,33 (шаг 97, дальше 96 — у конкурента так же:
// верх глифа 251,33 / 348,33 / 444,33 / 540,33). Пятая строка — под нав-баром.

export const List9314Row1: Story = {
  name: 'Список, строка 1 (9314)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9314', 237.33) },
};

export const List9314Row2: Story = {
  name: 'Список, строка 2 (9314)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9314', 334.33) },
};

export const List9314Row3: Story = {
  name: 'Список, строка 3 (9314)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9314', 430.33) },
};

export const List9314Row4: Story = {
  name: 'Список, строка 4 (9314)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9314', 526.33) },
};

// 9316 (прокручено): верх кругов 24,67 + 96·k, шесть строк целиком, седьмая — под нав-баром.

export const List9316Row1: Story = {
  name: 'Список, строка 1 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 24.67) },
};

export const List9316Row2: Story = {
  name: 'Список, строка 2 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 120.67) },
};

export const List9316Row3: Story = {
  name: 'Список, строка 3 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 216.67) },
};

export const List9316Row4: Story = {
  name: 'Список, строка 4 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 312.67) },
};

export const List9316Row5: Story = {
  name: 'Список, строка 5 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 408.67) },
};

export const List9316Row6: Story = {
  name: 'Список, строка 6 (9316)',
  tags: ['visual'],
  parameters: { frame: LIST_FRAME, visual: listVisual('9316', 504.67) },
};

// 9322 (избранное, поставщики): в избранном, верх кругов 181 и 278 (кольцо 177–181, 223–227).

export const ListActive9322Row1: Story = {
  name: 'Список, в избранном, строка 1 (9322)',
  tags: ['visual'],
  args: { pressed: true, 'aria-label': 'В избранное' },
  parameters: { frame: LIST_FRAME, visual: listVisual('9322', 181, true) },
};

export const ListActive9322Row2: Story = {
  name: 'Список, в избранном, строка 2 (9322)',
  tags: ['visual'],
  args: { pressed: true, 'aria-label': 'В избранное' },
  parameters: { frame: LIST_FRAME, visual: listVisual('9322', 278, true) },
};

// ── На фото товара, Ø35,67 ─────────────────────────────────────────────────────────────────
// Круг — в 9 от верхнего и правого края фото: x 145,33 / 335,33 (карточки 10–190 / 200–380),
// y — верх фото + 9.

export const Photo9300Card1: Story = {
  name: 'На фото, карточка 1 (9300)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9300-1'),
  parameters: { visual: photoVisual('9300', 145.33, 89.67, PHOTO) },
};

export const Photo9300Card2: Story = {
  name: 'На фото, карточка 2 (9300)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9300-2'),
  parameters: { visual: photoVisual('9300', 335.33, 89.67, PHOTO) },
};

export const Photo9300Card3: Story = {
  name: 'На фото, карточка 3 (9300)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9300-3'),
  parameters: { visual: photoVisual('9300', 145.33, 396.33, PHOTO) },
};

export const Photo9300Card4: Story = {
  name: 'На фото, карточка 4 (9300)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9300-4'),
  parameters: { visual: photoVisual('9300', 335.33, 396.33, PHOTO) },
};

export const Photo9317Card1: Story = {
  name: 'На фото, карточка 1 (9317)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9317-1'),
  parameters: { visual: photoVisual('9317', 145.33, 389.33, PHOTO) },
};

export const Photo9317Card2: Story = {
  name: 'На фото, карточка 2 (9317)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9317-2'),
  parameters: { visual: photoVisual('9317', 335.33, 389.33, PHOTO) },
};

export const Photo9318Card1: Story = {
  name: 'На фото, карточка 1 (9318)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9318-1'),
  parameters: { visual: photoVisual('9318', 145.33, 89.67, PHOTO) },
};

export const Photo9318Card2: Story = {
  name: 'На фото, карточка 2 (9318)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9318-2'),
  parameters: { visual: photoVisual('9318', 335.33, 89.67, PHOTO) },
};

/** Второй ряд «Акций» на 1 px ниже, чем у 9300: верх круга 397,33 (по глифу и рамке). */
export const Photo9318Card3: Story = {
  name: 'На фото, карточка 3 (9318)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9318-3'),
  parameters: { visual: photoVisual('9318', 145.33, 397.33, PHOTO) },
};

export const Photo9318Card4: Story = {
  name: 'На фото, карточка 4 (9318)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9318-4'),
  parameters: { visual: photoVisual('9318', 335.33, 397.33, PHOTO) },
};

/**
 * Поиск [9319]: карточки уже (поля 12, §12.5) — и круг меньше: 35,33 (145,67–181 × 175–210,33).
 * У конкурента круг, видимо, масштабируется с карточкой (35,67 / 180 ≈ 35,33 / 178); у нас
 * размер один — Ø35,67 в (145,33; 175): край слева и снизу расходится на 0,33.
 */
export const Photo9319Card1: Story = {
  name: 'На фото, карточка 1 (9319)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9319-1'),
  parameters: { visual: photoVisual('9319', 145.33, 175, PHOTO) },
};

/** Поиск [9319]: круг эталона 333,67–369 × 175–210,33, у нас — (333,33; 175). */
export const Photo9319Card2: Story = {
  name: 'На фото, карточка 2 (9319)',
  tags: ['visual'],
  args: { variant: 'photo' },
  render: photo('fav-9319-2'),
  parameters: { visual: photoVisual('9319', 333.33, 175, PHOTO) },
};

// 9321 (избранное, товары): в избранном, круги 145,33 / 335,33 × 161,33, кольцо 157,33–161,33.

/**
 * Карточка 1 [9321]: сквозь низ круга видна граница тёмной толстовки и серого фона — диагональ
 * (146,8; 179,5) → (159,3; 194,1). Её закрывают три маски вдоль диагонали (сердце — в 2,5 px).
 */
export const PhotoActive9321Card1: Story = {
  name: 'На фото, в избранном, карточка 1 (9321)',
  tags: ['visual'],
  args: { variant: 'photo', pressed: true, 'aria-label': 'В избранное' },
  render: photo('fav-9321-1'),
  parameters: {
    visual: {
      ...photoVisual('9321', 145.33, 161.33, PHOTO, true),
      masks: [
        { x: 146, y: 178.67, width: 5, height: 5.33, reason: SEE_THROUGH },
        { x: 150, y: 183.67, width: 5, height: 5.33, reason: SEE_THROUGH },
        { x: 154, y: 188.67, width: 6, height: 6, reason: SEE_THROUGH },
      ],
    },
  },
};

/**
 * Карточка 2 [9321]: сквозь низ круга видна светлая деталь фото под сердцем
 * (345–358,5 × 185–194,5) — две маски: под острием сердца и у его левого края.
 */
export const PhotoActive9321Card2: Story = {
  name: 'На фото, в избранном, карточка 2 (9321)',
  tags: ['visual'],
  args: { variant: 'photo', pressed: true, 'aria-label': 'В избранное' },
  render: photo('fav-9321-2'),
  parameters: {
    visual: {
      ...photoVisual('9321', 335.33, 161.33, PHOTO, true),
      masks: [
        { x: 344.67, y: 190.67, width: 15, height: 4.67, reason: SEE_THROUGH },
        { x: 345.33, y: 184.67, width: 2.33, height: 6, reason: SEE_THROUGH },
      ],
    },
  },
};

// ── Стекло на фото карусели «Горячих», Ø30 [9326] ──────────────────────────────────────────
// Круги 128,67 / 264,33 × 452,33 (шаг карусели 135,67, §12.5), отступ 7 от угла фото. Третья
// карточка обрезана краем карусели — её сердца не видно.

export const Glass9326Card1: Story = {
  name: 'Стекло, карточка 1 (9326)',
  tags: ['visual'],
  args: { variant: 'glass' },
  render: glass('fav-9326-1'),
  parameters: { visual: photoVisual('9326', 128.67, 452.33, GLASS) },
};

export const Glass9326Card2: Story = {
  name: 'Стекло, карточка 2 (9326)',
  tags: ['visual'],
  args: { variant: 'glass' },
  render: glass('fav-9326-2'),
  parameters: { visual: photoVisual('9326', 264.33, 452.33, GLASS) },
};

// ── Состояния без скриншота ───────────────────────────────────────────────────────────────

/** [уточнить] Стекло в избранном на скриншотах не видно (§12.7): тот же рецепт, что на фото. */
export const GlassActive: Story = {
  name: 'Стекло, в избранном',
  args: { variant: 'glass', pressed: true, 'aria-label': 'В избранное' },
  render: glass('fav-9326-1'),
  parameters: { visual: { place: { x: 128.67 - CROP, y: 452.33 - CROP } } },
};

/** [уточнить] Скриншота нет (§12.7): глиф `icon-muted`, нажатие отключено. */
export const ListDisabled: Story = {
  name: 'Список, недоступна',
  args: { disabled: true },
  parameters: { frame: LIST_FRAME, visual: { place: { x: 323, y: 237.33 } } },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const ListPressed: Story = {
  name: 'Список, нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { frame: LIST_FRAME, visual: { place: { x: 323, y: 237.33 } } },
};

/** Нажатие в избранном (§12.7). */
export const ListActivePressed: Story = {
  name: 'Список, в избранном, нажата',
  args: { pressed: true, 'aria-label': 'В избранное', className: 'scale-97 brightness-96' },
  parameters: { frame: LIST_FRAME, visual: { place: { x: 323, y: 181 } } },
};

/** [уточнить] Скриншота нет (§12.7). */
export const PhotoDisabled: Story = {
  name: 'На фото, недоступна',
  args: { variant: 'photo', disabled: true },
  render: photo('fav-9300-1'),
  parameters: { visual: { place: { x: 145.33 - CROP, y: 89.67 - CROP } } },
};
