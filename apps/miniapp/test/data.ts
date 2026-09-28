import type {
  AccessStateName,
  BootstrapResponse,
  CategoryNodeDto,
  PhotoDto,
  ProductCardDto,
  SupplierDto,
  TileDto,
} from '@tema/contracts';

// Данные для тестов экранов: ответы API в форме контрактов @tema/contracts.

export const uuid = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

export function photo(name: string): PhotoDto {
  const urls = { x2: `/img/${name}@2x`, x3: `/img/${name}@3x` };
  return { avif: urls, webp: urls, width: 1080, height: 1320, thumbhash: 'AAAA' };
}

export const TILES: TileDto[] = [
  { id: uuid(1), title: 'Поставщики', image: photo('suppliers'), target: { type: 'suppliers' } },
  { id: uuid(2), title: 'Акции', image: photo('promo'), target: { type: 'promo' } },
  {
    id: uuid(3),
    title: 'Новый Год',
    image: null,
    target: { type: 'category', category_id: uuid(103) },
  },
];

/** Дерево категорий bootstrap: «Женщинам» с двумя подкатегориями и «Новый Год» без них. */
export const WOMEN = uuid(104);
export const BLOUSES = uuid(1041);
export const DRESSES = uuid(1042);
export const CATEGORIES: CategoryNodeDto[] = [
  {
    id: WOMEN,
    title: 'Женщинам',
    children: [
      { id: BLOUSES, title: 'Блузки и рубашки' },
      { id: DRESSES, title: 'Платья' },
    ],
  },
  { id: uuid(103), title: 'Новый Год', children: [] },
];

export function product(
  n: number,
  title: string,
  price: number,
  extra: Partial<ProductCardDto> = {},
) {
  return {
    id: uuid(500 + n),
    title,
    price,
    old_price: null,
    discount_percent: null,
    is_hot: false,
    images: [photo(`p${n}`)],
    ...extra,
  } satisfies ProductCardDto;
}

/** Поставщик списка [9314]: аватар — пресет `supplier-thumb` (квадрат). */
export function supplier(n: number, name: string, extra: Partial<SupplierDto> = {}) {
  return {
    id: uuid(700 + n),
    name,
    description: null,
    avatar: photo(`s${n}`),
    ...extra,
  } satisfies SupplierDto;
}

export interface BootOptions {
  access?: AccessStateName;
  favorites?: string[];
  /** Избранные поставщики (только с доступом, §6.2). */
  favoriteSuppliers?: string[];
  currency?: 'RUB' | 'KZT';
  /** Фото профиля (пресет `avatar`, §5.4); по умолчанию фото нет. */
  avatar?: PhotoDto | null;
}

export function boot({
  access = 'trial',
  favorites = [],
  favoriteSuppliers = [],
  currency = 'RUB',
  avatar = null,
}: BootOptions = {}) {
  const until = access === 'inactive' ? null : new Date(Date.now() + 86_400_000).toISOString();
  return {
    session: { token: 'test-session', expires_at: new Date(Date.now() + 86_400_000).toISOString() },
    user: {
      id: uuid(900),
      currency,
      identity: {
        platform: 'telegram',
        username: 'dev',
        first_name: 'Dev',
        last_name: null,
        language_code: 'ru',
        avatar,
      },
    },
    bot_started: true,
    allows_write_to_pm: true,
    access: {
      state: access,
      until,
      trial:
        access === 'trial' && until !== null
          ? { started_at: new Date().toISOString(), ends_at: until }
          : null,
    },
    favorites: {
      products: favorites.length,
      suppliers: favoriteSuppliers.length,
      total: favorites.length + favoriteSuppliers.length,
      product_ids: favorites,
      supplier_ids: favoriteSuppliers,
    },
    catalog: { version: 1, tiles: TILES, categories: CATEGORIES },
    fx: { kzt_per_rub: 5.94, date: '2026-09-28' },
    payments: {
      plan: {
        title: 'Подписка {BRAND}',
        period_label: '/мес',
        price_rub: 49_900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 30,
      },
      methods: ['yookassa', 'stars'],
      email_form_required: true,
    },
  } satisfies BootstrapResponse;
}
