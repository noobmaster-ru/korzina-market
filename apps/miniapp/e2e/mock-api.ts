import type { Page } from '@playwright/test';
import type {
  AccessStateName,
  BootstrapResponse,
  PhotoDto,
  ProductCardDto,
  ProductPage,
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

export const HOT = [1, 2, 3, 4].map((n) => product(n, `Горячий товар ${n}`, { is_hot: true }));
/** Выдача поиска длиннее экрана: 12 карточек, 6 рядов. */
export const FOUND = Array.from({ length: 12 }, (_, i) => product(10 + i, `Штаны ${i + 1}`));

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
    catalog: { version: 1, tiles: TILES, categories: [] },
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
      default:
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
