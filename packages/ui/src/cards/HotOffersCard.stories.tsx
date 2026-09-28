// Истории HotOffersCard и HotCarousel: «Горячие предложения» на главной без доступа [9326].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { CARDS_9326, HotCards9326, MASKS_9326, SCROLL_9326 } from '../_fixtures/hot-9326.tsx';
import { HotCarousel, HotOffersCard } from './HotOffersCard.tsx';
import { ProductCardCompactSkeleton } from './ProductCardCompact.tsx';

const meta = {
  title: 'Cards/HotOffersCard',
  component: HotOffersCard,
  args: { title: 'Горячие предложения', children: null },
  argTypes: { children: { control: false }, onOpenAll: { action: 'open-all' } },
  render: (args) => (
    <HotOffersCard {...args}>
      <HotCarousel
        ref={(el) => {
          if (el) el.scrollLeft = SCROLL_9326;
        }}
      >
        <HotCards9326 />
      </HotCarousel>
    </HotOffersCard>
  ),
  parameters: {
    visual: { place: { x: 6, y: 388.33, width: 378 } } satisfies VisualParams,
  },
} satisfies Meta<typeof HotOffersCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Главная без доступа [9326], §12.5: карточка 6–384 с 388,33, карусель прокручена на 115,
 * скрытый контент с обеих сторон — гаснут оба края. Область — 382,33–626: выше — SubscribeCard
 * (низ 374,33, её тень — только цвет), ниже — нав-бар (названия карточек под ним). Маски —
 * внутренность фото в зоне гашения (`MASKS_9326`).
 *
 * Hot и ♡ эталона из фикстур стёрты (их место сверяют бейджи и кнопки карточек); внутренность
 * фото и ♡ — под масками (`hotCardMasks`).
 *
 * Остаточные расхождения: у верхнего края карточки эталон темнее — туда падает тень
 * SubscribeCard, которой в истории нет.
 */
export const Home9326: Story = {
  name: 'Главная без доступа (9326)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9326',
      place: { x: 6, y: 388.33, width: 378 },
      region: { x: 0, y: 382.33, width: 390, height: 243.67 },
      masks: MASKS_9326,
    } satisfies VisualParams,
  },
};

/**
 * [уточнить] Начало прокрутки — так карусель выглядит при первом открытии главной; скриншота нет.
 * Слева скрытого контента нет, поэтому гаснет только правый край (см. HotCarousel).
 */
export const AtStart: Story = {
  name: 'Начало прокрутки',
  render: (args) => (
    <HotOffersCard {...args}>
      <HotCarousel>
        <HotCards9326 cards={CARDS_9326.slice(1)} />
      </HotCarousel>
    </HotOffersCard>
  ),
};

/** Нажатие строки заголовка (§12.7): `pressable`. Куда ведёт — [ждём скрин]. */
export const PressedHeader: Story = {
  name: 'Заголовок нажат',
  render: (args) => (
    <HotOffersCard {...args} className="[&_h2_button]:scale-97 [&_h2_button]:brightness-96">
      <HotCarousel>
        <HotCards9326 cards={CARDS_9326.slice(1)} />
      </HotCarousel>
    </HotOffersCard>
  ),
};

/** [уточнить] Загрузка (§12.7): карусель из скелетонов, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: (args) => (
    <HotOffersCard {...args}>
      <HotCarousel aria-busy>
        {['a', 'b', 'c'].map((k) => (
          <ProductCardCompactSkeleton key={k} />
        ))}
      </HotCarousel>
    </HotOffersCard>
  ),
};
