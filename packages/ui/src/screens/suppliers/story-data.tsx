// Данные историй группы «suppliers» (этап 3.5): контент эталонов 9314 и 9316 (список), 9315
// (шторка категорий) и 9317 (страница поставщика), тексты TEXTS.md «Поставщики». Поставщики
// и аватары — те же, что в историях SupplierList и SupplierHeaderCard (фикстуры этих эталонов).
// Только для историй: в пакет не экспортируется.
import type { FilterCardProps } from '../../cards/FilterCard.tsx';
import type { SupplierRowProps } from '../../cards/SupplierList.tsx';
import type { CategoryOption } from '../../sheets/CategoryPickerSheet.tsx';
import type { CardData } from '../catalog/list-data.tsx';

/** Тексты экранов: TEXTS.md «Поставщики»; подпись сердца — как в историях SupplierList. */
export const SUPPLIERS_TEXTS = {
  title: 'Поставщики',
  back: 'Назад',
  filter: {
    label: 'Категории',
    title: 'Все категории',
    subtitle: 'Показаны все поставщики каталога',
    buttonLabel: 'Фильтры',
  },
  sheetTitle: 'Категории',
  sheetSubtitle: 'Можно выбрать несколько',
  /** «Сбросить» — в шапке шторки и последним чипом карточки [9445, 9446]. */
  reset: 'Сбросить',
  /** Выбран фильтр [9445, 9446]: заголовок карточки и подзаголовок шторки, подзаголовок карточки. */
  selected: '3 выбрано',
  selectedSubtitle: 'Поставщики с товарами выбранных категорий',
  /** Без доступа — заглушки приложения (TEXTS.md), кнопка — как на 9326. */
  locked: {
    title: 'Поставщики доступны по подписке',
    children: 'Оформите подписку, чтобы видеть поставщиков, их контакты и ассортимент.',
    action: 'Оформить подписку',
  },
  contacts: 'Контакты поставщика',
  favorite: 'Избранное',
  favoriteLabel: 'В избранное',
} as const;

/**
 * Эмодзи в имени — как в SupplierList.stories.tsx (там же замеры): эталон снят в WebKit на iOS,
 * где глиф эмодзи крупнее, чем в Chrome на macOS, поэтому в истории он увеличен в 1,19 раза
 * и получил поля 1,17 — строка переносится, как на эталоне.
 */
function Emoji({ children }: { children: string }) {
  return <span className="mx-[1.17px] text-[1.19em]">{children}</span>;
}

export type SupplierData = Pick<SupplierRowProps, 'name' | 'description' | 'avatarSrc'> & {
  id: string;
};

const fixture = (name: string) => `/fixtures/${name}.png`;

/**
 * Строки 9314. 5-я (MELADO) уходит под нав-бар: над баром видно 20 px её аватара, фикстуры нет —
 * плейсхолдер под маской. 6-я видна полосой под баром (верх аватара с 704,17), её нет на
 * других скриншотах — плейсхолдер под маской, имя условное.
 */
export const SUPPLIERS_9314: SupplierData[] = [
  {
    id: 's1',
    name: 'К Б 2А-34 Женская одежда ISMAT',
    description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
    avatarSrc: fixture('supplier-avatar-square'),
  },
  {
    id: 's2',
    name: (
      <>
        MAZARINI К/Б <Emoji>2️⃣</Emoji>
        <Emoji>🅰️</Emoji>-<Emoji>3️⃣</Emoji>
        <Emoji>4️⃣</Emoji>
      </>
    ),
    avatarSrc: fixture('supplier-avatar-9314-2'),
  },
  { id: 's3', name: 'MARELLA КБ 2Г-11 САДОВОД', avatarSrc: fixture('supplier-avatar-9314-3') },
  { id: 's4', name: 'Salimjon | Женская одежда', avatarSrc: fixture('supplier-avatar-9314-4') },
  { id: 's5', name: 'MELADO | Женская одежда', avatarSrc: null },
  { id: 's6', name: 'Поставщик', avatarSrc: null },
];

/**
 * Строки 9316 (прокручено): 7-я — без аватара (плейсхолдер `store`), 8-я видна под нав-баром
 * (аватар без фикстуры — под маской).
 */
export const SUPPLIERS_9316: SupplierData[] = [
  { id: 't1', name: 'VIBESHOP', avatarSrc: fixture('supplier-avatar-9316-1') },
  {
    id: 't2',
    name: 'Somoniyon | Женская одежда',
    avatarSrc: fixture('supplier-avatar-9316-2'),
  },
  { id: 't3', name: '1000 мелочей!', avatarSrc: fixture('supplier-avatar-9316-3') },
  { id: 't4', name: 'MARS | Мужская одежда', avatarSrc: fixture('supplier-avatar-9316-4') },
  {
    id: 't5',
    name: 'Модный Путь | Женская одежда |',
    avatarSrc: fixture('supplier-avatar-9316-5'),
  },
  {
    id: 't6',
    name: (
      <>
        Твой Стиль <Emoji>🎀</Emoji>
      </>
    ),
    avatarSrc: fixture('supplier-avatar-9316-6'),
  },
  { id: 't7', name: '1001 мелочей. Посуда', avatarSrc: null },
  { id: 't8', name: '1000 мелочей', avatarSrc: null },
];

/** Категории шторки [9315] — плитки каталога без «Поставщиков» и «Акций», порядок 9315. */
export const CATEGORIES_9315: CategoryOption[] = [
  'Новый Год',
  'Женщинам',
  'Мужчинам',
  'Одежда для детей',
  'Обувь',
  'Сумки',
  'Головные уборы',
  'Текстиль',
  'Аксессуары',
  'Игрушки',
  'Товары для дома',
  'Косметика и парфюмерия',
  'Канцтовары',
].map((label, index) => ({ id: String(index + 1), label }));

/** Фильтр 9445/9446: «Новый Год», «Одежда для детей», «Обувь» — id из CATEGORIES_9315. */
export const SELECTED_9446 = ['1', '4', '5'];

/** Карточка фильтра с выбором [9445, 9446]: «3 выбрано», чипы категорий и «Сбросить». */
export const FILTER_9446: FilterCardProps = {
  ...SUPPLIERS_TEXTS.filter,
  title: SUPPLIERS_TEXTS.selected,
  subtitle: SUPPLIERS_TEXTS.selectedSubtitle,
  chips: CATEGORIES_9315.filter((category) => SELECTED_9446.includes(category.id)).map(
    (category) => ({ key: category.id, label: category.label }),
  ),
  reset: { label: SUPPLIERS_TEXTS.reset },
};

/**
 * Строки 9446 (фильтр по трём категориям): ISMAT — в избранном (сердце залито), 4-я уходит под
 * нав-бар: видно 30 px её аватара — плейсхолдер под маской.
 */
export const SUPPLIERS_9446: (SupplierData & { favorite: boolean })[] = [
  { ...(SUPPLIERS_9314[0] as SupplierData), favorite: true },
  { ...(SUPPLIERS_9314[3] as SupplierData), favorite: false },
  { id: 'k3', name: 'KIDS_SAD', avatarSrc: fixture('supplier-avatar-9446-3'), favorite: false },
  { id: 'k4', name: 'Нижнее бельё для всей семьи', avatarSrc: null, favorite: false },
  { id: 'k5', name: 'Товары для дома', avatarSrc: null, favorite: false },
];

/** Шапка страницы поставщика [9317]: тот же ISMAT, портрет — фикстура 9317. */
export const SUPPLIER_9317 = {
  name: 'К Б 2А-34 Женская одежда ISMAT',
  description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
  avatarSrc: fixture('supplier-avatar-portrait'),
};

/**
 * Шапка страницы MARELLA [9462]: без описания, портрет шире, чем у ISMAT (фото 54,67 × 67,33) —
 * пропорции приходят из API (`avatar {w, h}`, §6.2).
 */
export const SUPPLIER_9462 = {
  name: 'MARELLA КБ 2Г-11 САДОВОД',
  avatarSrc: fixture('supplier-avatar-9462'),
  avatarAspectRatio: 54.67 / 67.33,
};

/** Фото карусели: фикстура первым слайдом, остальные слайды не видны — та же картинка. */
const photos = (name: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${name}.webp`);

/**
 * Ассортимент [9317]: первый ряд — как в ProductGrid Supplier9317 (точки 5 и 4); второй ряд
 * (фото с 687) виден полосой под нав-баром — фото без фикстур, у левой карточки Hot. Цены
 * и названия второго ряда — ниже кадра, условные.
 */
export const PRODUCTS_9317: CardData[] = [
  {
    id: 'a1',
    photos: photos('product-supplier-1', 5),
    price: '1 100 ₽',
    name: 'Детский костюм',
  },
  { id: 'a2', photos: photos('product-supplier-2', 4), price: '2 300 ₽', name: 'Костюм тройка' },
  { id: 'a3', photos: [], price: '1 500 ₽', name: 'Костюм', hot: 'Hot' },
  { id: 'a4', photos: [], price: '900 ₽', name: 'Кофта' },
];

/**
 * Ассортимент MARELLA [9462]: первый ряд — штаны (4 фото) и шубка (3); второй ряд (фото с 645)
 * целиком под нав-баром — фото без фикстур, цены и названия условные.
 */
export const PRODUCTS_9462: CardData[] = [
  {
    id: 'm1',
    photos: photos('product-supplier-9462-1', 4),
    price: '1 700 ₽',
    name: 'Базовые кожаные клёш штаны',
  },
  { id: 'm2', photos: photos('product-supplier-9462-2', 3), price: '2 500 ₽', name: 'Шубка' },
  { id: 'm3', photos: [], price: '1 900 ₽', name: 'Пальто' },
  { id: 'm4', photos: [], price: '2 100 ₽', name: 'Куртка' },
];
