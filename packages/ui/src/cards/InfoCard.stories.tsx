// Истории InfoCard: карточка «ВАЖНО!» на главной с доступом [9294].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { REF_BRAND } from '../_fixtures/reference.ts';
import { InfoCard } from './InfoCard.tsx';

const meta = {
  title: 'Cards/InfoCard',
  component: InfoCard,
  // Тексты — TEXTS.md «Главная, есть доступ (9294)», бренд — как на скриншоте.
  args: {
    title: `${REF_BRAND} — это платформа доступа к поставщикам.`,
    badge: 'ВАЖНО!',
    children: `Все заказы, оплата и доставка происходят напрямую между вами и поставщиком. Поставщики и команда ${REF_BRAND} никогда не пишут первыми в личные сообщения.`,
  },
} satisfies Meta<typeof InfoCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Главная [9294], §12.5: карточка 10–380 × 148–351. Область — карточка с запасом 6 px; синий
 * хедер кончается на 138, плитки начинаются с 365 — в область не попадают.
 *
 * Остаточные расхождения (p95 0,47):
 * - текст в кадре на 0,33 правее (абзац: глифы с 27,0 против 26,67): паддинг взят по краям
 *   боксов (плашка, кнопка SubscribeCard — 15,67), а боковой отступ глифа в Chrome больше, чем
 *   на эталоне, на 1 device px. Подгонять паддинг под глиф не стали: на iOS текст уехал бы влево;
 * - форма отдельных глифов iOS и Chrome (у «В» на iOS глиф шире на ≈1 px);
 * - левый край карточки — жёлтое на светлом, перепад у порога Собеля (одиночные точки «только
 *   в кадре»). Тень под карточкой — ±3 уровня.
 */
export const Home9294: Story = {
  name: 'Главная (9294)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9294',
      place: { x: 10, y: 148, width: 370 },
      region: { x: 4, y: 142, width: 382, height: 216 },
    } satisfies VisualParams,
  },
};
