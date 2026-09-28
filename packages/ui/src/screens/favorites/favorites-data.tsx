// Данные историй группы «favorites» (этап 2, шаг 3): контент эталонов 9321 (товары) и 9322
// (поставщики) и тексты TEXTS.md «Избранное». Только для историй: в пакет не экспортируется.
// Товары и поставщики — те же, что в компонентных историях ProductGrid Favorites9321 и SupplierList
// Favorites9322 (фото и аватары — фикстуры этих эталонов).
import type { SupplierRowProps } from '../../cards/SupplierList.tsx';
import type { SegmentedTab } from '../../controls/SegmentedTabs.tsx';
import type { FavoritesTab } from './FavoritesScreen.tsx';

/** Тексты экрана: TEXTS.md «Общие элементы» и «Избранное». */
export const FAVORITES_TEXTS = {
  searchPlaceholder: 'Найти в избранном',
  /** Подписи для скринридера: на скриншотах их нет, в TEXTS.md тоже [уточнить]. */
  sortLabel: 'Сортировка',
  tabsLabel: 'Избранное',
  empty: 'В избранном пока пусто',
  /** Заглушки приложения (TEXTS.md «Заглушки до текстов заказчика»): у конкурента не видно. */
  searchEmpty: 'Ничего не нашлось. Попробуйте другой запрос.',
  locked: {
    title: 'Поставщики доступны по подписке',
    children: 'Оформите подписку, чтобы видеть поставщиков, их контакты и ассортимент.',
    action: 'Оформить подписку',
  },
} as const;

/** Подпись кнопки-сердца для скринридера — как в историях ProductGrid и SupplierList. */
export const FAVORITE_LABEL = 'В избранное';

/** Табы «Товары N / Поставщики N». */
export function favoritesTabs(
  products: number,
  suppliers: number,
): readonly [SegmentedTab<FavoritesTab>, SegmentedTab<FavoritesTab>] {
  return [
    { value: 'products', label: 'Товары', count: products },
    { value: 'suppliers', label: 'Поставщики', count: suppliers },
  ];
}

/** Фото карусели: фикстура первым слайдом, остальные слайды не видны — та же картинка. */
const photos = (fixture: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${fixture}.webp`);

/** Товары 9321: два костюма, у второго Hot; точки — 3 и 4 фото. */
export const PRODUCTS_9321 = [
  {
    id: 'product-fav-1',
    photos: photos('product-fav-1', 3),
    price: '4 500 ₽',
    name: 'Мужской спортивный костюм',
    hot: undefined,
  },
  {
    id: 'product-fav-2',
    photos: photos('product-fav-2', 4),
    price: '499 ₽',
    name: 'Мужской спортивный костюм',
    hot: 'Hot',
  },
];

/**
 * Эмодзи в имени — как в SupplierList.stories.tsx (там же замеры): эталон снят в WebKit на iOS,
 * где глиф эмодзи крупнее, чем в Chrome на macOS, поэтому в истории он увеличен в 1,19 раза
 * и получил поля 1,17 — строка переносится, как на эталоне.
 */
function Emoji({ children }: { children: string }) {
  return <span className="mx-[1.17px] text-[1.19em]">{children}</span>;
}

type SupplierData = Pick<SupplierRowProps, 'name' | 'description' | 'avatarSrc'> & {
  id: string;
};

/** Поставщики 9322 — те же, что 1–2 в 9314, аватары — фикстуры 9322. */
export const SUPPLIERS_9322: SupplierData[] = [
  {
    id: 'supplier-9322-1',
    name: 'К Б 2А-34 Женская одежда ISMAT',
    description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
    avatarSrc: '/fixtures/supplier-avatar-9322-1.png',
  },
  {
    id: 'supplier-9322-2',
    name: (
      <>
        MAZARINI К/Б <Emoji>2️⃣</Emoji>
        <Emoji>🅰️</Emoji>-<Emoji>3️⃣</Emoji>
        <Emoji>4️⃣</Emoji>
      </>
    ),
    avatarSrc: '/fixtures/supplier-avatar-9322-2.png',
  },
];
