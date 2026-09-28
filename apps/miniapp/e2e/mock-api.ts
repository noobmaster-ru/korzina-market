import type { Page } from '@playwright/test';
import type {
  AccessStateName,
  BootstrapResponse,
  CategoryNodeDto,
  CategoryResponse,
  PhotoDto,
  ProductCardDto,
  ProductDetailDto,
  ProductPage,
  SupplierContactsResponse,
  SupplierDto,
  SupplierPage,
  TileDto,
} from '@tema/contracts';

// Подменённый API для E2E: ответы в форме контрактов @tema/contracts. Картинки — однотонная
// заглушка: E2E проверяет поведение, а не фото.

export const uuid = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** PNG 1×1 цвета `placeholder` (#DCE1E8). */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN43HHnPwAHzwNkEezU0wAAAABJRU5ErkJggg==',
  'base64',
);

function photo(name: string): PhotoDto {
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
  {
    id: uuid(4),
    title: 'Женщинам',
    image: photo('women'),
    target: { type: 'category', category_id: uuid(104) },
  },
  {
    id: uuid(5),
    title: 'Мужчинам',
    image: photo('men'),
    target: { type: 'category', category_id: uuid(105) },
  },
  {
    id: uuid(6),
    title: 'Одежда для детей',
    image: photo('kids'),
    target: { type: 'category', category_id: uuid(106) },
  },
];

function product(n: number, title: string, extra: Partial<ProductCardDto> = {}): ProductCardDto {
  return {
    id: uuid(500 + n),
    title,
    price: 100_000 + n * 1000,
    old_price: null,
    discount_percent: null,
    is_hot: false,
    images: [photo(`p${n}`), photo(`p${n}b`)],
    ...extra,
  };
}

/** «Женщинам» [9299]: две подкатегории, у первой миниатюра. */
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
];
const WOMEN_RESPONSE: CategoryResponse = {
  id: WOMEN,
  title: 'Женщинам',
  parent_id: null,
  children: [
    { id: BLOUSES, title: 'Блузки и рубашки', image: photo('blouses') },
    { id: DRESSES, title: 'Платья', image: null },
  ],
};

export const HOT = [1, 2, 3, 4].map((n) => product(n, `Горячий товар ${n}`, { is_hot: true }));
/**
 * Список подкатегории длиннее экрана: 12 карточек, 6 рядов [9300]. «Новинки» идут от дорогих
 * к дешёвым — «Дешевле» (price_asc) переворачивает порядок.
 */
export const LIST = Array.from({ length: 12 }, (_, i) =>
  product(30 + i, `Блузка ${i + 1}`, { price: 500_000 - i * 10_000 }),
);
/** «Акции» [9318]: старая цена и скидка. */
export const PROMO = [1, 2, 3, 4].map((n) =>
  product(60 + n, `Костюм ${n}`, {
    price: 99_900,
    old_price: 150_000,
    discount_percent: 33,
    is_hot: true,
  }),
);
/** Выдача поиска длиннее экрана: 12 карточек, 6 рядов. */
export const FOUND = Array.from({ length: 12 }, (_, i) => product(10 + i, `Штаны ${i + 1}`));

/** Поставщик товаров мока и его контакт [9302, 9303]. */
export const SUPPLIER = { id: uuid(701), name: 'Женская и мужская одежда' };

/**
 * Список поставщиков [9314] длиннее двух экранов и двух страниц: 45 строк, страницы по 30 (§6.2) —
 * проверка виртуализации и подгрузки. Первый — поставщик товаров мока; у каждого третьего
 * описание, у каждого пятого нет аватара [9316]. «Женщинам» в фильтре — только первые пять.
 */
export const SUPPLIERS: SupplierDto[] = Array.from({ length: 45 }, (_, i) => ({
  id: i === 0 ? SUPPLIER.id : uuid(702 + i),
  name: i === 0 ? SUPPLIER.name : `Поставщик ${i + 1}`,
  description: i % 3 === 0 ? 'Прямой поставщик ТК Садовод' : null,
  avatar: i % 5 === 4 ? null : photo(`s${i}`),
}));
const SUPPLIERS_PAGE = 30;

function suppliersPage(url: URL): SupplierPage {
  const categories = url.searchParams.get('categories');
  const list =
    categories === null ? SUPPLIERS : categories.includes(WOMEN) ? SUPPLIERS.slice(0, 5) : [];
  const start = Number(url.searchParams.get('cursor') ?? 0);
  const end = start + SUPPLIERS_PAGE;
  return {
    items: list.slice(start, end),
    next_cursor: end < list.length ? String(end) : null,
  };
}

/** Шапка страницы поставщика [9317]: портрет `supplier-hero`. */
function supplierDetail(id: string): SupplierDto | undefined {
  const found = SUPPLIERS.find((item) => item.id === id);
  return found && { ...found, avatar: { ...photo(`hero-${id}`), width: 143, height: 204 } };
}
export const CONTACTS: SupplierContactsResponse = {
  contacts: [{ type: 'telegram', value: 'https://t.me/saladin113' }],
};

/** Страница товара [9301]: любой товар мока с описанием и поставщиком. */
function productDetail(id: string): ProductDetailDto | undefined {
  const card = [...HOT, ...FOUND, ...LIST, ...PROMO].find((item) => item.id === id);
  return card && { ...card, description: 'Единый размер 48-50-52-54-56', supplier: SUPPLIER };
}

export interface MockOptions {
  access?: AccessStateName;
}

export function bootstrap({ access = 'trial' }: MockOptions = {}): BootstrapResponse {
  const until = access === 'inactive' ? null : new Date(Date.now() + 86_400_000).toISOString();
  return {
    session: { token: 'e2e-session', expires_at: new Date(Date.now() + 86_400_000).toISOString() },
    user: {
      id: uuid(900),
      currency: 'RUB',
      identity: {
        platform: 'telegram',
        username: 'e2e',
        first_name: 'E2E',
        last_name: null,
        language_code: 'ru',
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
    favorites: { products: 0, suppliers: 0, total: 0, product_ids: [], supplier_ids: [] },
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
  };
}

/** Подменяет `/api/v1/*` и `/img/*` страницы; возвращает журнал запросов к API. */
export async function mockApi(page: Page, options: MockOptions = {}): Promise<string[]> {
  const calls: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push(`${request.method()} ${url.pathname}${url.search}`);
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const page = (items: ProductCardDto[]): ProductPage => ({ items, next_cursor: null });
    switch (url.pathname) {
      case '/api/v1/bootstrap':
        return json(bootstrap(options));
      case '/api/v1/hot/products':
        return json(page(HOT));
      case '/api/v1/search':
        return json(page(FOUND));
      case `/api/v1/categories/${WOMEN}`:
        return json(WOMEN_RESPONSE);
      case '/api/v1/promo/products':
        return json(page(PROMO));
      default:
        if (/^\/api\/v1\/categories\/[^/]+\/products$/.test(url.pathname)) {
          // Порядок — по ?sort=, как на сервере: «Дешевле» — по цене.
          const sorted =
            url.searchParams.get('sort') === 'price_asc'
              ? [...LIST].sort((a, b) => a.price - b.price)
              : LIST;
          return json(page(sorted));
        }
        if (url.pathname.startsWith('/api/v1/products/')) {
          const detail = productDetail(url.pathname.split('/').at(-1) ?? '');
          if (detail) return json(detail);
        }
        if (
          url.pathname.startsWith('/api/v1/suppliers') ||
          url.pathname.startsWith('/api/v1/favorites/suppliers/')
        ) {
          // Без доступа — 402 с данными шторки оплаты (§6.2, правило paywall 5).
          if (options.access === 'inactive') {
            return json(
              {
                error: { code: 'payment_required', message: 'Нужна подписка' },
                paywall: bootstrap(options).payments,
              },
              402,
            );
          }
          if (url.pathname === '/api/v1/suppliers') return json(suppliersPage(url));
          if (url.pathname.startsWith('/api/v1/favorites/suppliers/')) {
            return json({ products: 0, suppliers: request.method() === 'PUT' ? 1 : 0, total: 1 });
          }
          const [, , , , id, part] = url.pathname.split('/');
          if (part === 'contacts' && id === SUPPLIER.id) return json(CONTACTS);
          if (part === 'products') return json(page(LIST));
          const detail = supplierDetail(id ?? '');
          if (part === undefined && detail) return json(detail);
        }
        if (url.pathname.startsWith('/api/v1/favorites/products/')) {
          return json({ products: 1, suppliers: 0, total: 1 });
        }
        return json({ error: { code: 'not_found', message: 'e2e: нет мока' } }, 404);
    }
  });
  await page.route('**/img/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }),
  );
  return calls;
}
