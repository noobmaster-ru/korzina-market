// Карусель «ТОП товары недели» эталона 9451 — для историй HomeSection, ProductCardCompact
// и экранных историй главной. Только для историй: в пакет не экспортируется.
import type { CSSProperties } from 'react';
import { ProductCardCompact } from '../cards/ProductCardCompact.tsx';
import { topCardMasks } from './masks.ts';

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

/**
 * Карточки 9451. Бегунок полосы прокрутки — 84,67 из дорожки 330,67: в ленте 10 карточек.
 * Прокручено на 150: 1-я — целиком за левым краем, 2-я обрезана им — видны «500 ₽»
 * и «…енская зимняя / …ртка с…» (цена и начало названия условные), 4-я обрезана правым краем,
 * 5–10-я — за ним. Карточки за краями — без фото.
 */
export const CARDS_9451 = [
  { key: '0', image: undefined, price: '800 ₽', name: 'Шуба' },
  {
    key: '1',
    image: edge('top-photo-1-edge', 'right'),
    price: '1 500 ₽',
    name: 'Женская зимняя куртка с капюшоном',
  },
  {
    key: '2',
    image: <img src="/fixtures/top-photo-2.webp" alt="" />,
    price: '1 000 ₽',
    name: 'Трикотажный костюм',
  },
  {
    key: '3',
    image: edge('top-photo-3-edge', 'left'),
    price: '600 ₽',
    name: 'Кардиган на пуговицах',
  },
  ...['Платье', 'Юбка', 'Пальто', 'Свитер', 'Рубашка', 'Брюки'].map((name, index) => ({
    key: String(index + 4),
    image: undefined,
    price: '900 ₽',
    name,
  })),
];

export function TopCards9451() {
  return CARDS_9451.map(({ key, ...card }) => (
    <ProductCardCompact key={key} {...card} favorite={false} favoriteLabel="В избранное" href="#" />
  ));
}

/** Прокрутка карусели на 9451: рамка фото 2-й карточки с 142,33 — прокручено на 150. */
export const SCROLL_9451 = 150;

const DOUBLE_FADE =
  'фикстура вырезана из эталона уже погашенной маской края карусели, в кадре маска гасит фото второй раз';

/**
 * Маски карусели 9451: зоны гашения у краёв (фото 1-й карточки 21–57, 3-й — 333–369) и фото
 * карточек (`topCardMasks`). Цены и названия у краёв гаснут один раз и в эталоне, и в кадре —
 * они и проверяют край маски.
 */
export const MASKS_9451 = [
  { x: 21, y: 157.67, width: 36, height: 149, reason: `1-я карточка: ${DOUBLE_FADE}` },
  { x: 335, y: 157.67, width: 34, height: 149, reason: `3-я карточка: ${DOUBLE_FADE}` },
  ...topCardMasks(6.67),
  ...topCardMasks(142.33),
  ...topCardMasks(278),
];
