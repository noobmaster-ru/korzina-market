// Истории SupplierBlock, SupplierAction и SupplierActionsCard: блок «ПОСТАВЩИК» на странице
// товара [9302] и карточка действий на странице поставщика [9317]. Тексты — TEXTS.md
// («Контакты поставщика», «Ассортимент поставщика», «Избранное»), имя поставщика — контент.
//
// Остаточные расхождения (review.png и границы просмотрены): правые края кнопок у эталона чуть
// размыты тенью (доля «только эталон» 1,4–1,6 %); на 9317 иконки эталона на 0,67 выше центра
// кнопки (на 9302 — по центру), max 22–29 px — одиночные точки слабого края белой рамки.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heart, MessageCircle } from 'lucide-react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SupplierAction, SupplierActionsCard, SupplierBlock } from './SupplierBlock.tsx';

const meta = {
  title: 'Cards/SupplierBlock',
  component: SupplierBlock,
  args: {
    label: 'Поставщик',
    name: 'Женская и мужская одежда',
    contactsLabel: 'Контакты поставщика',
    assortmentLabel: 'Ассортимент поставщика',
  },
} satisfies Meta<typeof SupplierBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

/** «ПОСТАВЩИК» [9302]: 358×182 на 16 × 377, кнопки 160×67 на 477–544; область — ± 4. */
export const Supplier9302: Story = {
  name: '«Поставщик» (9302)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9302',
      place: { x: 16, y: 377, width: 358 },
      region: { x: 12, y: 373, width: 366, height: 190 },
    } satisfies VisualParams,
  },
};

/**
 * Карточка действий на странице поставщика [9317]: 16–374 × 250,67–360,67, «Контакты
 * поставщика» и «Избранное» (heart 25 по замеру, §12.6 — 26); область — ± 4. «Избранное» —
 * переключатель (`pressed`): на 9317 поставщик не в избранном.
 */
export const ActionsCard9317: Story = {
  name: 'Карточка действий (9317)',
  tags: ['visual'],
  render: () => (
    <SupplierActionsCard>
      <SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>
      <SupplierAction icon={Heart} pressed={false}>
        Избранное
      </SupplierAction>
    </SupplierActionsCard>
  ),
  parameters: {
    visual: {
      ref: '9317',
      place: { x: 16, y: 250.67, width: 358 },
      region: { x: 12, y: 246.67, width: 366, height: 118 },
    } satisfies VisualParams,
  },
};

/** Имя поставщика в 2 строки и длиннее — обрезка с … (§12.3 `title-md`). [уточнить] Скриншота нет. */
export const LongName: Story = {
  name: 'Длинное имя',
  args: { name: 'К Б 2А-34 Женская одежда ISMAT — прямой поставщик ТК Садовод, корпус Б' },
  parameters: { visual: { place: { x: 16, y: 377, width: 358 } } satisfies VisualParams },
};

/** Нажатие (§12.7): `pressable` у кнопки — так выглядит `:active`. */
export const ActionPressed: Story = {
  name: 'Кнопка нажата',
  render: () => (
    <SupplierAction icon={MessageCircle} className="w-160 scale-97 brightness-96">
      Контакты поставщика
    </SupplierAction>
  ),
  parameters: { visual: { place: { x: 31, y: 477 } } satisfies VisualParams },
};

/** [уточнить] Скриншота нет (§12.7): иконка и текст `icon-muted`, нажатие отключено. */
export const ActionDisabled: Story = {
  name: 'Кнопка недоступна',
  render: () => (
    <SupplierAction icon={MessageCircle} className="w-160" disabled>
      Контакты поставщика
    </SupplierAction>
  ),
  parameters: { visual: { place: { x: 31, y: 477 } } satisfies VisualParams },
};

/**
 * Карточка действий, поставщик в избранном [9462]: «Избранное» нажата — сердце залито
 * `icon-muted`, фон и рамка кнопки те же. Карточка 16–374 × 208,67–318,67 — на 42 выше, чем
 * на 9317 (у MARELLA нет описания); область — ± 4.
 */
export const ActionsCard9462: Story = {
  name: 'Карточка действий, в избранном (9462)',
  tags: ['visual'],
  render: () => (
    <SupplierActionsCard>
      <SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>
      <SupplierAction icon={Heart} pressed>
        Избранное
      </SupplierAction>
    </SupplierActionsCard>
  ),
  parameters: {
    visual: {
      ref: '9462',
      place: { x: 16, y: 208.67, width: 358 },
      region: { x: 12, y: 204.67, width: 366, height: 118 },
    } satisfies VisualParams,
  },
};
