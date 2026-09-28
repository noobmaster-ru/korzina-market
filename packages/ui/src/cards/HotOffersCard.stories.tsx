// Истории HotOffersCard и HotCarousel: «Горячие предложения» на главной без доступа [9326].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { hotCardMasks } from '../_fixtures/masks.ts';
import { HotCarousel, HotOffersCard } from './HotOffersCard.tsx';
import { ProductCardCompact, ProductCardCompactSkeleton } from './ProductCardCompact.tsx';

/**
 * Полоса фото у края карусели: фикстура — только видимая часть, поэтому без масштабирования
 * (`object-fit: none`, `3x` — 1 CSS px на 3 px файла), прижата к нужному краю фото.
 */
const edge = (name: string, side: 'left' | 'right') => (
  <img
    src={`/fixtures/${name}.png`}
    srcSet={`/fixtures/${name}.png 3x`}
    alt=""
    style={{ objectFit: 'none', objectPosition: `${side} top` } satisfies CSSProperties}
  />
);
const photo = (name: string) => <img src={`/fixtures/${name}.webp`} alt="" />;

/**
 * Карточки 9326. Цены 2–4-й — со скриншота; названия — под нав-баром («Костюм с / объемными…»,
 * «Укороченное / пальто», «Шерстяной / свитер»). 1-я карточка за левым краем: видна полоса фото,
 * её цена и название за кадром (условные). 5-я — за правым краем.
 */
const CARDS = [
  { key: '1', image: edge('hot-photo-1-edge', 'right'), price: '450 ₽', name: 'Платье' },
  { key: '2', image: photo('hot-photo-2'), price: '499 ₽', name: 'Костюм с объемными рукавами' },
  { key: '3', image: photo('hot-photo-3'), price: '600 ₽', name: 'Укороченное пальто' },
  { key: '4', image: edge('hot-photo-4-edge', 'left'), price: '750 ₽', name: 'Шерстяной свитер' },
  { key: '5', image: undefined, price: '550 ₽', name: 'Рубашка' },
];

/** Карточки карусели: ♡ пустые, Hot у всех — как на 9326. */
function Cards({ cards }: { cards: typeof CARDS }) {
  return cards.map(({ key, ...card }) => (
    <ProductCardCompact
      key={key}
      {...card}
      hot="Hot"
      favorite={false}
      favoriteLabel="В избранное"
      href="#"
    />
  ));
}

/**
 * Прокрутка карусели как на 9326: правый край рамки фото 1-й карточки — 30, то есть её левый
 * край на −94 при начале карусели 21 — прокручено на 115.
 */
const SCROLL_9326 = 115;

/**
 * Фикстуры фото вырезаны из эталона, где у краёв карусели фото уже погашено маской
 * (HotCarousel, α 0,35 у края → 1 с 36 px: слева до 57, справа с 333). В кадре маска гасит эти
 * пиксели второй раз: 9326, y 560 — x 367 эталон #D6D2D1, кадр #EEEDED; x 50, y 520 — #5E5F5D
 * против #727271. Закрыта только внутренность фото в зоне гашения; рамки фото, бейджи Hot
 * и цены остаются в сравнении, и край маски проверяют цены «499 ₽» (42–101) и «750 ₽» (314–369):
 * они гаснут один раз и в эталоне, и в кадре.
 */
const DOUBLE_FADE =
  'фикстура вырезана из эталона уже погашенной маской края карусели, в кадре маска гасит фото второй раз';
const MASKS_9326 = [
  // 1-я карточка: видимая полоса фото 21–29 целиком в зоне гашения; рамка 29–30 — вне маски
  // с поясом 2 px.
  { x: 21, y: 449.33, width: 6.33, height: 143, reason: `1-я карточка: ${DOUBLE_FADE}` },
  // 2-я карточка: фото с 42,67 (рамка 41,67), гашение до 57; ниже бейджа Hot (низ 473,33).
  { x: 44.67, y: 476.33, width: 10.33, height: 116, reason: `2-я карточка: ${DOUBLE_FADE}` },
  // 4-я карточка: гашение с 333 до края карусели 369; ниже бейджа Hot (низ 473,33).
  { x: 335, y: 476.33, width: 34, height: 116, reason: `4-я карточка: ${DOUBLE_FADE}` },
  // Фото 2–4-й карточек: внутренность — фикстура из этого же эталона (открыты рамки с углами,
  // Hot и ♡ ± 6), внутренность ♡ — «сквозь стекло» (`hotCardMasks`).
  ...hotCardMasks(41.67),
  ...hotCardMasks(177.33),
  ...hotCardMasks(313),
];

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
        <Cards cards={CARDS} />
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
        <Cards cards={CARDS.slice(1)} />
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
        <Cards cards={CARDS.slice(1)} />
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
