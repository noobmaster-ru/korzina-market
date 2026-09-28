// Истории SupplierAvatar (§12.7): каждый аватар, который виден на эталонах, — история со сверкой.
// Квадрат — строки списка поставщиков 9314 / 9316 / 9322, портрет — страница поставщика 9317,
// плейсхолдер `store` — 7-я строка 9316. Фото — фикстуры из эталонов без рамки 1 px
// (visual/fixtures.manifest.ts, visual/fixtures-manifest/suppliers.ts): рамку, радиус и тень
// рисует компонент. Фон кадра — замер карточки-списка вокруг аватаров (#FDFDFE, 9314/9316).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SupplierAvatar } from './SupplierAvatar.tsx';

const meta = {
  title: 'Cards/SupplierAvatar',
  component: SupplierAvatar,
  args: { src: '/fixtures/supplier-avatar-square.png', shape: 'square' },
  argTypes: {
    shape: { control: 'inline-radio', options: ['square', 'portrait'] },
  },
  parameters: { frame: { background: '#FDFDFE' } },
} satisfies Meta<typeof SupplierAvatar>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Квадрат в строке списка: рамка с x 25, верх рамки — `y` (на 1 выше фото фикстуры). Область —
 * аватар ± 6 (снизу + 10: тень). `height` — если снизу аватар закрыт нав-баром.
 */
function squareVisual(ref: string, y: number, height = 70.33 + 16): VisualParams {
  return {
    ref,
    place: { x: 25, y },
    region: { x: 19, y: y - 6, width: 70.33 + 12, height },
  };
}

// ── 9314: рамки 223,33 / 320,33 / 416,33 / 512,33 ─────────────────────────────────────────

/**
 * 1-я строка [9314]: рамка 25–95,33 × 223,33–293,67. Остаток: у эталона рамка по верху и низу —
 * 0,67 px сплошной + 0,33 px сглаживания (фото стоит на дробной позиции), у нас — ровно 1 px.
 */
export const Square9314Row1: Story = {
  name: 'Квадрат, строка 1 (9314)',
  tags: ['visual'],
  parameters: { visual: squareVisual('9314', 223.33) },
};

export const Square9314Row2: Story = {
  name: 'Квадрат, строка 2 (9314)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9314-2.png' },
  parameters: { visual: squareVisual('9314', 320.33) },
};

/** 3-я строка [9314]: фото почти белое (#FAF9F7) — край фото на рамке #F8F8F9 не виден. */
export const Square9314Row3: Story = {
  name: 'Квадрат, строка 3 (9314)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9314-3.png' },
  parameters: { visual: squareVisual('9314', 416.33) },
};

export const Square9314Row4: Story = {
  name: 'Квадрат, строка 4 (9314)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9314-4.png' },
  parameters: { visual: squareVisual('9314', 512.33) },
};

// ── 9316 (прокручено): рамки 10,67 / 106,67 / … / 586,67, шаг 96 ──────────────────────────

export const Square9316Row1: Story = {
  name: 'Квадрат, строка 1 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-1.png' },
  parameters: { visual: squareVisual('9316', 10.67) },
};

export const Square9316Row2: Story = {
  name: 'Квадрат, строка 2 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-2.png' },
  parameters: { visual: squareVisual('9316', 106.67) },
};

export const Square9316Row3: Story = {
  name: 'Квадрат, строка 3 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-3.png' },
  parameters: { visual: squareVisual('9316', 202.67) },
};

export const Square9316Row4: Story = {
  name: 'Квадрат, строка 4 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-4.png' },
  parameters: { visual: squareVisual('9316', 298.67) },
};

export const Square9316Row5: Story = {
  name: 'Квадрат, строка 5 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-5.png' },
  parameters: { visual: squareVisual('9316', 394.67) },
};

export const Square9316Row6: Story = {
  name: 'Квадрат, строка 6 (9316)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9316-6.png' },
  parameters: { visual: squareVisual('9316', 490.67) },
};

/**
 * Плейсхолдер [9316, 7-я строка «1001 мелочей. Посуда»]: рамка с 586,67, `store` 24 по центру
 * (глиф 49–71 с 611). Ниже 628,67 аватар закрыт нав-баром — область до 626: верх аватара,
 * углы, блик под рамкой и верх иконки.
 */
export const Placeholder9316: Story = {
  name: 'Плейсхолдер store (9316)',
  tags: ['visual'],
  args: { src: null },
  parameters: { visual: squareVisual('9316', 586.67, 626 - 580.67) },
};

// ── 9322 (избранное): рамки 167 / 264 ──────────────────────────────────────────────────────

export const Square9322Row1: Story = {
  name: 'Квадрат, избранное, строка 1 (9322)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9322-1.png' },
  parameters: { visual: squareVisual('9322', 167) },
};

export const Square9322Row2: Story = {
  name: 'Квадрат, избранное, строка 2 (9322)',
  tags: ['visual'],
  args: { src: '/fixtures/supplier-avatar-9322-2.png' },
  parameters: { visual: squareVisual('9322', 264) },
};

// ── 9317: портрет ──────────────────────────────────────────────────────────────────────────

/**
 * Портрет [9317]: рамка 32,67–82,33 × 94,33–164,33, фото 47,67×68 (фикстура 143×204 device px —
 * пропорции из API, `avatar {w, h}`).
 */
export const Portrait9317: Story = {
  name: 'Портрет (9317)',
  tags: ['visual'],
  args: {
    src: '/fixtures/supplier-avatar-portrait.png',
    shape: 'portrait',
    aspectRatio: 143 / 204,
  },
  parameters: {
    visual: {
      ref: '9317',
      place: { x: 32.67, y: 94.33 },
      region: { x: 26.67, y: 88.33, width: 49.67 + 12, height: 70 + 16 },
    } satisfies VisualParams,
  },
};

/**
 * Портрет с квадратным фото (§5.4 `supplier-hero`: высота 68, ширина по пропорциям): логотип
 * MAZARINI из 9314 — 68×68 в рамке 70×70, без кропа. На скриншотах такого портрета нет.
 */
export const PortraitSquarePhoto: Story = {
  name: 'Портрет, квадратное фото',
  args: { src: '/fixtures/supplier-avatar-9314-2.png', shape: 'portrait', aspectRatio: 1 },
  parameters: { visual: { place: { x: 32.67, y: 94.33 } } satisfies VisualParams },
};

/** [уточнить] Портрет без картинки на скриншотах не виден: плейсхолдер как у квадрата. */
export const PortraitPlaceholder: Story = {
  name: 'Портрет, плейсхолдер',
  args: { src: null, shape: 'portrait' },
  parameters: { visual: { place: { x: 32.67, y: 94.33 } } satisfies VisualParams },
};
