// Истории SubscribeCard: карточка «Оформить подписку» на главной без доступа [9326].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { REF_BRAND } from '../_fixtures/reference.ts';
import { SubscribeCard } from './SubscribeCard.tsx';

const meta = {
  title: 'Cards/SubscribeCard',
  component: SubscribeCard,
  // Тексты — TEXTS.md «Главная, нет доступа (9326)» (⚠️ конфликт #5), бренд — как на скриншоте.
  args: {
    title: `Вы находитесь в пробной версии приложения ${REF_BRAND}`,
    children:
      'Чтобы получить доступ к полной версии приложения и получить возможность заказывать товары - оформите подписку.',
    action: 'Оформить подписку',
  },
  argTypes: { onSubscribe: { action: 'subscribe' } },
} satisfies Meta<typeof SubscribeCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Главная без доступа [9326], §12.5: карточка 10–380 × 148–374,33. Область — карточка с запасом
 * 6 px сверху и по бокам и 4 px снизу: HotOffersCard начинается с 388,33.
 *
 * Остаточные расхождения (p95 0,33): край кнопки совпадает до device px (25,67), текст в кадре
 * на 0,33 правее — боковой отступ глифа в Chrome (см. паддинг в SubscribeCard); форма глифов
 * заголовка (iOS «В» шире и ниже, см. комментарий в SubscribeCard); под карточкой эталон темнее
 * на 4–6 уровней — туда же падает тень HotOffersCard, которой в истории нет (граница низа —
 * «красная» справа и «голубая» слева).
 */
export const Home9326: Story = {
  name: 'Главная без доступа (9326)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9326',
      place: { x: 10, y: 148, width: 370 },
      region: { x: 4, y: 142, width: 382, height: 236.33 },
    } satisfies VisualParams,
  },
};
