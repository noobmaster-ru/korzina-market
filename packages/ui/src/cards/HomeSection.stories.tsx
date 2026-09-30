// Истории HomeSection и HotCarousel: блоки главной — «⭐ ТОП товары недели» [9451] со сверкой,
// «📦 ТОП поставщики недели» и «FAQ» — без тега (сверяются экранные истории 9453, 9454).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { CARDS_9451, MASKS_9451, SCROLL_9451, TopCards9451 } from '../_fixtures/top-9451.tsx';
import { Accordion, AccordionItem } from './Accordion.tsx';
import { HomeSection } from './HomeSection.tsx';
import { HotCarousel } from './HotCarousel.tsx';
import { ProductCardCompact, ProductCardCompactSkeleton } from './ProductCardCompact.tsx';

const meta = {
  title: 'Cards/HomeSection',
  component: HomeSection,
  args: { badge: { icon: 'star', label: 'ТОП' }, title: 'товары недели', children: null },
  argTypes: { children: { control: false }, onOpenAll: { action: 'open-all' } },
  render: (args) => (
    <HomeSection {...args}>
      <HotCarousel
        ref={(el) => {
          if (el) el.scrollLeft = SCROLL_9451;
        }}
      >
        <TopCards9451 />
      </HotCarousel>
    </HomeSection>
  ),
  parameters: {
    visual: { place: { x: 6, y: 100, width: 378 } } satisfies VisualParams,
  },
} satisfies Meta<typeof HomeSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * «ТОП товары недели» [9451]: карточка 6–384 × 100–430, карусель прокручена на 150 — скрытый
 * контент с обеих сторон, гаснут оба края; бегунок полосы прокрутки — 66,33–151. Область —
 * карточка ± 4: выше — свёрнутый хедер главной и его тень. Маски — внутренность фото и зоны
 * гашения (`MASKS_9451`).
 */
export const TopProducts9451: Story = {
  name: '«ТОП товары недели» (9451)',
  tags: ['visual'],
  args: { onOpenAll: () => {} },
  parameters: {
    visual: {
      ref: '9451',
      place: { x: 6, y: 100, width: 378 },
      region: { x: 2, y: 98, width: 386, height: 336 },
      masks: MASKS_9451,
    } satisfies VisualParams,
  },
};

/**
 * [уточнить] Начало прокрутки — так карусель выглядит при первом открытии главной; скриншота
 * нет. Слева скрытого контента нет: гаснет только правый край, бегунок — у левого края.
 */
export const AtStart: Story = {
  name: 'Начало прокрутки',
  args: { onOpenAll: () => {} },
  render: (args) => (
    <HomeSection {...args}>
      <HotCarousel>
        <TopCards9451 />
      </HotCarousel>
    </HomeSection>
  ),
};

/** Три карточки помещаются целиком: прокрутки нет, бегунок — во всю дорожку. [уточнить] */
export const FewProducts: Story = {
  name: 'Мало товаров',
  args: { onOpenAll: () => {} },
  render: (args) => (
    <HomeSection {...args}>
      <HotCarousel>
        {CARDS_9451.slice(2, 4).map(({ key, ...card }) => (
          <ProductCardCompact
            key={key}
            {...card}
            favorite={false}
            favoriteLabel="В избранное"
            href="#"
          />
        ))}
      </HotCarousel>
    </HomeSection>
  ),
};

/** [уточнить] Загрузка (§12.7): карусель из скелетонов, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { onOpenAll: () => {} },
  render: (args) => (
    <HomeSection {...args}>
      <HotCarousel aria-busy>
        {['a', 'b', 'c'].map((k) => (
          <ProductCardCompactSkeleton key={k} />
        ))}
      </HotCarousel>
    </HomeSection>
  ),
};

/**
 * «ТОП поставщики недели» без доступа [9453]: заголовок и шеврон приглушены. Содержимое блока
 * задаёт приложение (строки поставщиков или карточка подписки), здесь — заглушка.
 */
export const SuppliersMuted: Story = {
  name: '«ТОП поставщики недели», без доступа',
  args: {
    badge: { icon: 'package', label: 'ТОП' },
    title: 'поставщики недели',
    muted: true,
    onOpenAll: () => {},
  },
  render: (args) => (
    <HomeSection {...args}>
      <div className="h-120 rounded-20 bg-surface-soft" />
    </HomeSection>
  ),
};

/** «FAQ Ответы на вопросы» [9453, 9454]: пилюля без иконки, шеврона нет. */
export const Faq: Story = {
  name: '«FAQ Ответы на вопросы»',
  args: { badge: { label: 'FAQ' }, title: 'Ответы на вопросы' },
  render: (args) => (
    <HomeSection {...args}>
      <Accordion>
        {['Как оформить заказ?', 'Подписка оплачивается один раз или каждый месяц?'].map((q) => (
          <AccordionItem key={q} question={q}>
            Ответ.
          </AccordionItem>
        ))}
      </Accordion>
    </HomeSection>
  ),
};
