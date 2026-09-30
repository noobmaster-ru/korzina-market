// Данные историй списков группы «catalog» (этап 3.3): товары эталонов 9300 («Блузки и рубашки»),
// 9318 («Акции»), 9448 («Аксессуары», этап 6.4) и 9455 («Горячие предложения», этап 6.5), они же —
// выдача поиска в историях без эталона. Фото — фикстуры, вырезанные
// из эталонов (visual/fixtures-manifest/product.ts); их оверлеи (сердце, Hot, скидка, точки)
// стирает загрузчик `cardsLoader` до рендера, как в историях ProductGrid. Только для историй.
import type { ComponentProps, ReactNode } from 'react';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  type PhotoOverlays,
  photoMasks,
} from '../../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../../visual/harness/shared.ts';
import { ProductCard } from '../../cards/ProductCard.tsx';

type Masks = NonNullable<VisualParams['masks']>;

export type CardData = Omit<
  ComponentProps<typeof ProductCard>,
  'favoriteLabel' | 'href' | 'favorite' | 'photos'
> & { id: string; photos: string[] };

/** Подпись кнопки-сердца для скринридера — как в историях ProductGrid. */
export const FAVORITE_LABEL = 'В избранное';

/** Фото карусели: фикстура первым слайдом, остальные слайды не видны — та же картинка. */
const photos = (fixture: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${fixture}.webp`);

/**
 * «Блузки и рубашки» [9300]: ряды 1–2 — как в ProductGrid List9300. Третий ряд (фото с 694)
 * виден полосой под нав-баром (702,67–718,67): фото без фикстуры (заглушка), сердца на месте,
 * бейджей нет. Цены и названия третьего ряда — ниже кадра, условные.
 */
export const PRODUCTS_9300: CardData[] = [
  { id: 'g1', photos: photos('product-grid-1', 5), price: '1 700 ₽', name: 'Рубашка' },
  { id: 'g2', photos: photos('product-grid-2', 5), price: '500 ₽', name: 'Блузка' },
  { id: 'g3', photos: photos('product-grid-3', 4), price: '250 ₽', name: 'Блузка', hot: 'Hot' },
  {
    id: 'g4',
    photos: photos('product-grid-4', 5),
    price: '1 700 ₽',
    name: 'Рубашка с акцентом',
  },
  { id: 'g5', photos: [], price: '1 200 ₽', name: 'Блузка' },
  { id: 'g6', photos: [], price: '900 ₽', name: 'Рубашка' },
];

/**
 * «Акции» [9318]: ряды 1–2 — как в ProductGrid Promo9318 (точки xs, скидки, старые цены, у всех
 * Hot). Третий ряд (фото с 696,01) — полоса под нав-баром: у левой карточки Hot, у правой нет;
 * скидки и цены — ниже кадра, условные.
 */
export const PRODUCTS_9318: CardData[] = [
  {
    id: 'p1',
    photos: photos('product-promo-1', 4),
    discount: 33,
    price: '999 ₽',
    oldPrice: '1 500 ₽',
    name: 'Мужской костюм двойка',
    hot: 'Hot',
  },
  {
    id: 'p2',
    photos: photos('product-promo-2', 4),
    discount: 60,
    price: '799 ₽',
    oldPrice: '2 000 ₽',
    name: 'Костюм 3в-1',
    hot: 'Hot',
  },
  {
    id: 'p3',
    photos: photos('product-promo-3', 5),
    discount: 87,
    price: '200 ₽',
    oldPrice: '1 500 ₽',
    name: 'Кофта',
    hot: 'Hot',
  },
  {
    id: 'p4',
    photos: photos('product-promo-4', 5),
    discount: 80,
    price: '300 ₽',
    oldPrice: '1 500 ₽',
    name: 'Костюм двойка',
    hot: 'Hot',
  },
  { id: 'p5', photos: [], price: '450 ₽', oldPrice: '1 000 ₽', name: 'Платье', hot: 'Hot' },
  { id: 'p6', photos: [], price: '700 ₽', oldPrice: '1 400 ₽', name: 'Костюм' },
].map((card) => ({ ...card, dots: 'xs' as const }));

/**
 * «Аксессуары» категории «Новый Год» [9448]: сетка 9300, три товара — у ёлки и шаров по 2 фото,
 * у банта 4. Цена третьего — под нав-баром, название — ниже кадра, условное.
 */
export const PRODUCTS_9448: CardData[] = [
  { id: 'a1', photos: photos('product-acc-1', 2), price: '5 400 ₽', name: 'Ёлка' },
  { id: 'a2', photos: photos('product-acc-2', 2), price: '300 ₽', name: 'БАРХАТНЫЕ ШАРЫ' },
  { id: 'a3', photos: photos('product-acc-3', 4), price: '100 ₽', name: 'Бант' },
];

/**
 * «Горячие предложения» [9455]: сетка 9300, у всех Hot; у пижамы 2 фото, у остальных 3. Название
 * первой — в 2 строки с «…». Названия второго ряда — под нав-баром, условные; третий ряд — полоса
 * под нав-баром (Hot у обеих карточек), цены — ниже кадра, условные.
 */
export const PRODUCTS_9455: CardData[] = [
  {
    id: 'h1',
    photos: photos('product-hot-1', 3),
    price: '1 000 ₽',
    name: 'Теплый костюм из футера молочного цвета',
  },
  { id: 'h2', photos: photos('product-hot-2', 3), price: '399 ₽', name: 'Худи' },
  { id: 'h3', photos: photos('product-hot-3', 2), price: '499 ₽', name: 'Пижама' },
  { id: 'h4', photos: photos('product-hot-4', 3), price: '600 ₽', name: 'Пиджак' },
  { id: 'h5', photos: [], price: '800 ₽', name: 'Платье' },
  { id: 'h6', photos: [], price: '900 ₽', name: 'Костюм' },
].map((card) => ({ ...card, hot: 'Hot' }));

/** Загрузчик истории: адреса фикстур без оверлеев эталона (`loaded.erased`). */
export const cardsLoader = (items: readonly CardData[]) => async () => ({
  erased: await erasedFixtureUrls(items.flatMap((item) => item.photos)),
});

/** Карточки из данных; фото — стёртые загрузчиком адреса. */
export function productCards(
  items: readonly CardData[],
  loaded: Record<string, unknown>,
): ReactNode[] {
  const erased = (loaded.erased ?? {}) as Record<string, string>;
  return items.map(({ id, photos: urls, ...item }) => (
    <ProductCard
      key={id}
      href="#"
      favorite={false}
      favoriteLabel={FAVORITE_LABEL}
      {...item}
      photos={urls.map((url) => erased[url] ?? url)}
    />
  ));
}

/** Маски внутренней области фото карточек с фикстурами (причина — в product.ts). */
export function photoMasksOf(fixtures: readonly string[]): Masks {
  return fixtures.flatMap((name) => {
    const overlays = PHOTO_OVERLAYS[name];
    if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
    return photoMasks(overlays);
  });
}

const ROW3_REASON =
  'Третий ряд под нав-баром: видно 16 px фото, фикстуры нет (в истории — заглушка). Открыты ' +
  'рамка фото, сердце и бейдж ± 6';

/**
 * Маски фото третьего ряда (с `top`): как у фото с фикстурой — открыты рамка, углы, сердце и
 * бейджи ± 6; `hot` — Hot у левой карточки (слева 8,33, сверху 8,67 от внешнего края фото),
 * `'both'` — у обеих [9455].
 * `reason` — для ряда под нав-баром другого экрана (второй ряд страницы поставщика 9317).
 */
export function row3Masks(top: number, hot: boolean | 'both', reason = ROW3_REASON): Masks {
  const photo = (x: number) => ({ x, y: top, width: 180, height: 219.67, radius: 16 });
  const heart = (x: number) => ({ x: x + 180 - 9 - 35.67, y: top + 9, size: 35.67, ring: 0 });
  const cards: PhotoOverlays[] = [10, 200].map((x) => ({
    ref: '',
    photo: photo(x),
    heart: heart(x),
    badges:
      hot === 'both' || (hot && x === 10)
        ? [{ x: x + 8.33, y: top + 8.67, width: 62.67, height: 25.67, radius: 12.83 }]
        : [],
  }));
  return cards.flatMap((overlays) => photoMasks(overlays, reason));
}
