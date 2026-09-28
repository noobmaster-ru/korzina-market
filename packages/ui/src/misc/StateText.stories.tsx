// Истории StateTitle и StateDesc: «Настройки» без доступа [9327] — со сверкой. Фон кадра —
// SubscriptionCard в своих координатах; ширина колонки — как в карточке (заголовок — до чипа).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { StateDesc, StateTitle } from './StateText.tsx';

const meta = {
  title: 'Misc/StateText',
  component: StateTitle,
  args: { children: 'Нет активного доступа' },
} satisfies Meta<typeof StateTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

/** SubscriptionCard [9327] 16–374 × 84–531, фон `gradient-subscription-card` (§12.1). */
const CARD_FRAME = {
  background:
    'var(--gradient-subscription-card) 16px 84px / 358px 447px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

/**
 * Заголовок-состояние [9327]: колонка 35–256,67 (до чипа «Неактивен» 268,67 с зазором 12),
 * поэтому «Нет активного / доступа» — в 2 строки. Верх блока — cap 125,5 (глиф «Н» с 125,33).
 * Область — обе строки с запасом 4 px.
 *
 * Остаток (p95 1,00): на iOS буквы 22/800 жирнее и почти слипаются («Нет активного» — два
 * слова без внутренних просветов), края штрихов расходятся на 0,5–1 px.
 */
export const Title9327: Story = {
  name: 'Заголовок (9327)',
  tags: ['visual'],
  parameters: {
    frame: CARD_FRAME,
    visual: {
      ref: '9327',
      place: { x: 35, y: 125.5, width: 221.67 },
      region: { x: 31, y: 121, width: 170, height: 51 },
    } satisfies VisualParams,
  },
};

/**
 * Абзац [9327]: колонка 35–355, верх — cap 210,49 (глиф «Т» с 210,67), 3 строки по 18.
 * Область — абзац с запасом 4 px (разделители 190 и 281 вне области).
 *
 * Остаток (p95 0,67): слова 13,5/700 совпали в пределах 0,7 px, остальное — толщина штрихов.
 */
export const Desc9327: Story = {
  name: 'Абзац (9327)',
  tags: ['visual'],
  render: () => (
    <StateDesc>
      Текущий доступ к каталогу неактивен. Это не скрывает управление будущими автоматическими
      списаниями.
    </StateDesc>
  ),
  parameters: {
    frame: CARD_FRAME,
    visual: {
      ref: '9327',
      place: { x: 35, y: 210.49, width: 320 },
      region: { x: 31, y: 205, width: 328, height: 56 },
    } satisfies VisualParams,
  },
};

/** Заголовок в одну строку (ширины хватает — скриншота нет). */
export const TitleOneLine: Story = {
  name: 'Заголовок в строку',
  parameters: {
    frame: CARD_FRAME,
    visual: { place: { x: 35, y: 125.5, width: 320 } } satisfies VisualParams,
  },
};
