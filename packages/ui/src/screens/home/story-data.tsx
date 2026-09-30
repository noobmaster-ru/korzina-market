// Данные историй группы «home» (этап 3.2): контент эталонов 9294, 9326, 9325, 9319 — плитки,
// тексты карточек с брендом эталона (REF_BRAND: переносы строк должны совпасть), выдача поиска.
// Тексты — TEXTS.md «Главная, есть доступ» и «Главная, нет доступа». Картинки — фикстуры,
// вырезанные из эталонов (visual/fixtures-manifest/home-catalog.ts, product.ts). Только для историй.
import { REF_BRAND } from '../../_fixtures/reference.ts';
import { CategoryTile } from '../../cards/CategoryTile.tsx';

/** Картинка плитки из фикстур. */
const img = (name: string) => <img src={`/fixtures/${name}.png`} alt="" />;

/**
 * Плитки главной по порядку — как в истории CategoryTile HomeGrid9294: два ряда над нав-баром —
 * фикстуры главной, третий (с 666,33, под нав-баром) и дальше — картинки каталога (масштаб 1,047).
 */
const HOME_TILES: ReadonlyArray<{ label: string; image?: string }> = [
  { label: 'Поставщики', image: 'tile-suppliers-home' },
  { label: 'Акции', image: 'tile-promo-home' },
  { label: 'Новый Год' },
  { label: 'Женщинам', image: 'tile-women-home' },
  { label: 'Мужчинам', image: 'tile-men-home' },
  { label: 'Одежда для детей', image: 'tile-kids-home' },
  { label: 'Обувь', image: 'tile-shoes' },
  { label: 'Сумки', image: 'tile-bags' },
  { label: 'Головные уборы', image: 'tile-hats' },
  { label: 'Текстиль', image: 'tile-textile' },
  { label: 'Аксессуары', image: 'tile-accessories' },
  { label: 'Игрушки', image: 'tile-toys' },
  { label: 'Товары для дома' },
  { label: 'Косметика и парфюмерия' },
  { label: 'Канцтовары' },
];

export const homeTiles = () =>
  HOME_TILES.map((tile) => (
    <CategoryTile key={tile.label} image={tile.image ? img(tile.image) : undefined}>
      {tile.label}
    </CategoryTile>
  ));

/** Хедер: счётчик избранного 0 на всех эталонах главной. */
export const HOME_HEADER = {
  favoritesCount: 0,
  favoritesLabel: 'Избранное',
  search: { placeholder: 'Поиск' },
} as const;

/** InfoCard «ВАЖНО!» [9294]. */
export const INFO_9294 = {
  badge: 'ВАЖНО!',
  title: `${REF_BRAND} — это платформа доступа к поставщикам.`,
  children: `Все заказы, оплата и доставка происходят напрямую между вами и поставщиком. Поставщики и команда ${REF_BRAND} никогда не пишут первыми в личные сообщения.`,
};

/** SubscribeCard [9326] (⚠️ TEXTS.md, конфликт #5). */
export const SUBSCRIBE_9326 = {
  title: `Вы находитесь в пробной версии приложения ${REF_BRAND}`,
  children:
    'Чтобы получить доступ к полной версии приложения и получить возможность заказывать товары - оформите подписку.',
  action: 'Оформить подписку',
};

/** Фото карусели карточки: фикстура первым слайдом, остальные слайды не видны. */
const photos = (fixture: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${fixture}.webp`);

/** Выдача «Штаны» [9319]: как в истории ProductGrid Search9319. */
export const SEARCH_9319 = [
  { id: 'search-1', photos: photos('product-search-1', 4), price: '2 500 ₽', name: 'Штаны' },
  { id: 'search-2', photos: photos('product-search-2', 4), price: '1 500 ₽', name: 'Штаны' },
];

/**
 * Поиск «Трусы» [9459], клавиатура скрыта: ряд 1 — названия в две строки, у 2-й карточки одно
 * фото; ряд 2 — под нав-баром от 628,67, цены и названия ниже кадра — условные.
 */
export const SEARCH_9459 = [
  {
    id: 'search-9459-1',
    photos: photos('product-search-9459-1', 2),
    price: '500 ₽',
    name: 'Женские трусы (5 штук)',
  },
  {
    id: 'search-9459-2',
    photos: photos('product-search-9459-2', 1),
    price: '300 ₽',
    name: 'КОМПЛЕКТ ТОПИК +ТРУСЫ',
  },
  {
    id: 'search-9459-3',
    photos: photos('product-search-9459-3', 4),
    price: '300 ₽',
    name: 'Комплект',
  },
  {
    id: 'search-9459-4',
    photos: photos('product-search-9459-4', 4),
    price: '300 ₽',
    name: 'Комплект',
  },
];
