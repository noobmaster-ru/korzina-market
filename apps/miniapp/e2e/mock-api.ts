import type { Page } from '@playwright/test';
import type {
  AccessStateName,
  BillingStatusDto,
  BootstrapResponse,
  CategoryNodeDto,
  CategoryResponse,
  Currency,
  FaqResponse,
  FavoriteCounts,
  FavoritesSummary,
  PhotoDto,
  ProductCardDto,
  ProductDetailDto,
  ProductPage,
  SupplierContactsResponse,
  SupplierDto,
  SupplierPage,
  TileDto,
  TopSuppliersResponse,
} from '@tema/contracts';

// Подменённый API для E2E: ответы в форме контрактов @tema/contracts. Картинки — однотонная
// заглушка: E2E проверяет поведение, а не фото.

export const uuid = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** PNG 1×1 цвета `placeholder` (#DCE1E8). */
export const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO48/AFAAVCAqYrkvfWAAAAAElFTkSuQmCC',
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
/** Страница по 30 (§6.2). Курсор — смещение: для мока keyset не нужен. */
const PAGE_SIZE = 30;

function offsetPage<T>(list: readonly T[], url: URL): { items: T[]; next_cursor: string | null } {
  const start = Number(url.searchParams.get('cursor') ?? 0);
  const end = start + PAGE_SIZE;
  return {
    items: list.slice(start, end),
    next_cursor: end < list.length ? String(end) : null,
  };
}

function suppliersPage(url: URL): SupplierPage {
  const categories = url.searchParams.get('categories');
  const list =
    categories === null ? SUPPLIERS : categories.includes(WOMEN) ? SUPPLIERS.slice(0, 5) : [];
  return offsetPage(list, url);
}

/** Шапка страницы поставщика [9317]: портрет `supplier-hero`. */
function supplierDetail(id: string): SupplierDto | undefined {
  const found = SUPPLIERS.find((item) => item.id === id);
  return found && { ...found, avatar: { ...photo(`hero-${id}`), width: 143, height: 204 } };
}
export const CONTACTS: SupplierContactsResponse = {
  contacts: [{ type: 'telegram', value: 'https://t.me/saladin113' }],
};

/** Все товары мока: страница товара и списки избранного. */
const PRODUCTS = [...HOT, ...FOUND, ...LIST, ...PROMO];

/** Страница товара [9301]: любой товар мока с описанием и поставщиком. */
function productDetail(id: string): ProductDetailDto | undefined {
  const card = PRODUCTS.find((item) => item.id === id);
  return card && { ...card, description: 'Единый размер 48-50-52-54-56', supplier: SUPPLIER };
}

/** Избранное пользователя: id товаров и поставщиков мока, последние добавленные — первыми. */
export interface SavedFavorites {
  products: string[];
  suppliers: string[];
}

export interface MockOptions {
  access?: AccessStateName;
  /** Избранное на старте. PUT и DELETE его меняют, списки «Избранного» отдают его (§6.2). */
  favorites?: Partial<SavedFavorites>;
  /** Валюта пользователя на старте; PATCH /v1/me/settings её меняет (§8.5). */
  currency?: Currency;
  /** Есть ли у пользователя фото профиля (§5.4): картинки мока — однотонная заглушка. */
  avatar?: boolean;
  /** Нужна ли форма email и согласий перед оплатой картой (§8.3 п. 1); по умолчанию — да. */
  emailFormRequired?: boolean;
  /**
   * Оплата проходит (этап 5.5): после выдачи ссылки на оплату картой или счёта Stars следующий
   * bootstrap — с доступом. Сам bootstrap шторка запросит при возврате в приложение.
   */
  paysSuccessfully?: boolean;
}

/** FAQ приложения [9306–9313]: первые пункты TEXTS.md, бренд — плейсхолдером, как в сидах. */
export const FAQ: FaqResponse = {
  items: [
    {
      id: uuid(801),
      question: 'Как оформить заказ?',
      answer_blocks: [
        { type: 'paragraph', text: 'Корзина — это каталог поставщиков, а не интернет-магазин.' },
        {
          type: 'bullets',
          items: ['Откройте пост поставщика.', 'Свяжитесь с поставщиком напрямую.'],
        },
      ],
    },
    {
      id: uuid(802),
      question: 'Почему доставка платная?',
      answer_blocks: [{ type: 'paragraph', text: 'Мы не занимаемся доставкой товаров.' }],
    },
    {
      id: uuid(803),
      question: 'Кто принимает оплату за заказ?',
      answer_blocks: [{ type: 'paragraph', text: 'Оплата производится напрямую поставщику.' }],
    },
  ],
};

/** Счётчики и наборы id: без доступа поставщики не отдаются ни в каком виде (правило paywall 1). */
function favoritesSummary(saved: SavedFavorites, access: AccessStateName): FavoritesSummary {
  const suppliers = access === 'inactive' ? [] : saved.suppliers;
  return {
    products: saved.products.length,
    suppliers: suppliers.length,
    total: saved.products.length + suppliers.length,
    product_ids: saved.products,
    supplier_ids: suppliers,
  };
}

/**
 * «Найти в избранном» — подстрока без учёта регистра; «Дешевле» и «Дороже» — по цене, «Новинки» —
 * последние добавленные сначала, как на сервере (§19 п. 47).
 */
function favoriteProducts(saved: SavedFavorites, url: URL): ProductPage {
  const q = url.searchParams.get('q')?.toLowerCase();
  const items = saved.products
    .map((id) => PRODUCTS.find((item) => item.id === id))
    .filter((item): item is ProductCardDto => item !== undefined)
    .filter((item) => q === undefined || item.title.toLowerCase().includes(q));
  const sort = url.searchParams.get('sort');
  if (sort === 'price_asc') items.sort((a, b) => a.price - b.price);
  if (sort === 'price_desc') items.sort((a, b) => b.price - a.price);
  return offsetPage(items, url);
}

function favoriteSuppliers(saved: SavedFavorites, url: URL): SupplierPage {
  const q = url.searchParams.get('q')?.toLowerCase();
  const items = saved.suppliers
    .map((id) => SUPPLIERS.find((item) => item.id === id))
    .filter((item): item is SupplierDto => item !== undefined)
    .filter((item) => q === undefined || item.name.toLowerCase().includes(q));
  return offsetPage(items, url);
}

export function bootstrap(
  {
    access = 'trial',
    favorites,
    currency = 'RUB',
    avatar = false,
    emailFormRequired = true,
  }: MockOptions = {},
  saved: SavedFavorites = { products: [], suppliers: [], ...favorites },
): BootstrapResponse {
  const until = access === 'inactive' ? null : new Date(Date.now() + 86_400_000).toISOString();
  return {
    session: { token: 'e2e-session', expires_at: new Date(Date.now() + 86_400_000).toISOString() },
    user: {
      id: uuid(900),
      currency,
      identity: {
        platform: 'telegram',
        username: 'e2e',
        first_name: 'E2E',
        last_name: null,
        language_code: 'ru',
        avatar: avatar ? { ...photo('avatar'), width: 640, height: 640 } : null,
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
    favorites: favoritesSummary(saved, access),
    catalog: { version: 1, tiles: TILES, categories: CATEGORIES },
    fx: { kzt_per_rub: 5.94, date: '2026-09-28' },
    payments: {
      plan: {
        title: 'Подписка Корзина',
        period_label: '/мес',
        price_rub: 49_900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 0,
      },
      methods: ['yookassa', 'stars'],
      email_form_required: emailFormRequired,
    },
  };
}

/** Подменяет `/api/v1/*` и `/img/*` страницы; возвращает журнал запросов к API. */
export async function mockApi(page: Page, options: MockOptions = {}): Promise<string[]> {
  const calls: string[] = [];
  let access = options.access ?? 'trial';
  // Оплата (этап 5.5): форма заполнена — данные для чека есть; оплачено — доступ со следующего
  // bootstrap.
  let emailFormRequired = options.emailFormRequired ?? true;
  let paidAccess = access;
  // «Настройки» (этап 5.6): статус подписки по доступу; «Отменить подписку» выключает продление.
  let autoRenew = true;
  const billingUntil = new Date(Date.now() + 29 * 86_400_000 + 3_600_000).toISOString();
  const billingStatus = (): BillingStatusDto => {
    const { plan } = bootstrap(options).payments;
    const none = {
      subscription_id: null,
      can_enable_autorenew: false,
      renewal_terms: null,
      next_charge_at: null,
      next_charge_amount: null,
      provider: null,
      card: null,
    };
    if (access === 'inactive') {
      return {
        plan,
        status: 'inactive',
        access_until: null,
        days_left: 0,
        auto_renew: false,
        ...none,
      };
    }
    const until = billingUntil;
    if (access === 'trial') {
      return {
        plan,
        status: 'trial',
        access_until: until,
        days_left: 29,
        auto_renew: false,
        ...none,
      };
    }
    return {
      plan,
      status: access,
      access_until: until,
      days_left: 29,
      auto_renew: autoRenew,
      next_charge_at: autoRenew ? until : null,
      next_charge_amount: autoRenew ? { amount: plan.price_rub, currency: 'RUB' } : null,
      subscription_id: '0190aaaa-0000-7000-8000-000000000001',
      can_enable_autorenew: !autoRenew,
      renewal_terms: autoRenew
        ? null
        : {
            amount: plan.price_rub,
            period_days: 30,
            next_charge_at: until,
            document_id: '0190aaaa-0000-7000-8000-000000000002',
            revocation_id: null,
          },
      provider: 'yookassa',
      card: { last4: '4477', type: 'MasterCard' },
    };
  };
  const saved: SavedFavorites = {
    products: [...(options.favorites?.products ?? [])],
    suppliers: [...(options.favorites?.suppliers ?? [])],
  };
  // Настройки пользователя: сохранённая валюта попадает в следующий bootstrap (перезагрузка).
  let currency = options.currency ?? 'RUB';
  const counts = (): FavoriteCounts => {
    const { products, suppliers, total } = favoritesSummary(saved, access);
    return { products, suppliers, total };
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push(`${request.method()} ${url.pathname}${url.search}`);
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const page = (items: ProductCardDto[]): ProductPage => ({ items, next_cursor: null });
    // Без доступа — 402 с данными шторки оплаты (§6.2, правило paywall 5).
    const paymentRequired = () =>
      json(
        {
          error: { code: 'payment_required', message: 'Нужна подписка' },
          paywall: bootstrap({ ...options, emailFormRequired }).payments,
        },
        402,
      );
    const paid = () => {
      if (options.paysSuccessfully) paidAccess = 'paid';
    };

    // Избранное (§6.2): товары — и без доступа, поставщики — только с доступом.
    const [, , , section, kind, id] = url.pathname.split('/');
    if (section === 'favorites' && (kind === 'products' || kind === 'suppliers')) {
      if (kind === 'suppliers' && access === 'inactive') return paymentRequired();
      if (id === undefined) {
        return json(
          kind === 'products' ? favoriteProducts(saved, url) : favoriteSuppliers(saved, url),
        );
      }
      const rest = saved[kind].filter((item) => item !== id);
      saved[kind] = request.method() === 'PUT' ? [id, ...rest] : rest;
      return json(counts());
    }

    switch (url.pathname) {
      case '/api/v1/bootstrap':
        access = paidAccess;
        return json(bootstrap({ ...options, access, currency, emailFormRequired }, saved));
      case '/api/v1/billing':
        return json(billingStatus());
      case '/api/v1/billing/autorenew':
        autoRenew = (request.postDataJSON() as { enabled: boolean }).enabled;
        return json(billingStatus());
      // Оплата (§6.2 «Шторка оплаты», этап 5.5).
      case '/api/v1/billing/checkout-data':
        emailFormRequired = false;
        return json(bootstrap({ ...options, emailFormRequired }).payments);
      case '/api/v1/billing/checkout':
        if (emailFormRequired) return json({ status: 'form_required' });
        paid();
        return json({
          status: 'ready',
          url: '/pay/checkout?t=e2e-token',
          expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        });
      case '/api/v1/billing/stars/invoice':
        paid();
        return json({ status: 'ready', url: 'https://t.me/$e2eStarsInvoice' });
      case '/api/v1/faq':
        return json(FAQ);
      case '/api/v1/me/settings': {
        currency = (request.postDataJSON() as { currency: Currency }).currency;
        return json({ currency });
      }
      case '/api/v1/hot/products':
        return json(page(HOT));
      // «Горячие предложения» [9455]: все Hot, «Дешевле» — по цене.
      case '/api/v1/hot/list':
        return json(
          page(
            url.searchParams.get('sort') === 'price_asc'
              ? [...HOT].sort((a, b) => a.price - b.price)
              : HOT,
          ),
        );
      // RUM (§5.3): отчёты web-vitals, ответ — как у API.
      case '/api/v1/rum':
        return json({ ok: true });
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
        if (url.pathname.startsWith('/api/v1/suppliers')) {
          if (access === 'inactive') return paymentRequired();
          if (url.pathname === '/api/v1/suppliers') return json(suppliersPage(url));
          // «ТОП поставщики недели» на главной [9453]: первые три с флагом «ТОП».
          if (url.pathname === '/api/v1/suppliers/top') {
            return json({ items: SUPPLIERS.slice(0, 3) } satisfies TopSuppliersResponse);
          }
          const [, , , , id, part] = url.pathname.split('/');
          if (part === 'contacts' && id === SUPPLIER.id) return json(CONTACTS);
          if (part === 'products') return json(page(LIST));
          const detail = supplierDetail(id ?? '');
          if (part === undefined && detail) return json(detail);
        }
        return json({ error: { code: 'not_found', message: 'e2e: нет мока' } }, 404);
    }
  });
  await page.route('**/img/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }),
  );
  return calls;
}
