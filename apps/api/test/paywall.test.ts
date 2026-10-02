import {
  bearerAuthorization,
  billingStatusSchema,
  bootstrapResponseSchema,
  checkoutResponseSchema,
  favoriteCountsSchema,
  paymentRequiredResponseSchema,
  paywallSchema,
  productDetailSchema,
  productPageSchema,
  routes,
  starsInvoiceResponseSchema,
  supplierContactsResponseSchema,
  supplierPageSchema,
  supplierSchema,
  tmaAuthorization,
  topSuppliersResponseSchema,
} from '@tema/contracts';
import { RANKING_VERSION } from '@tema/domain';
import type { SearchStore } from '@tema/marketplaces/service';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registeredRoutes } from '../src/app.ts';
import {
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
  withQuery,
} from './catalog/fixtures.ts';
import { createTestContext, TEST_IMGPROXY, type TestContext } from './helpers.ts';

// Контрактный тест paywall (PLAN §18 п. 8, §6.2 «Правила paywall», решение 5, §19 п. 17).
//
// Идёт по реестру `routes` из @tema/contracts: у каждого маршрута Mini App должен быть
// пример запроса в `probes`, а каждый маршрут, который зарегистрировал API, должен быть в
// реестре (иначе тест падает — новый маршрут не ускользнёт ни с той, ни с другой стороны).
// Для каждого:
// - без доступа: маршрут с `requiresAccess` отвечает 402 с данными шторки оплаты и
//   `Cache-Control: private, no-store`; остальные отвечают 2xx, и ни в одном ответе нет
//   контактов, описания, аватара, списка и страницы поставщика, его ассортимента и избранных
//   поставщиков. Имя и id поставщика допустимы только в `supplier` страницы товара;
// - с доступом: всё это приходит.
// Поиск по имени поставщика без доступа его товары не находит (§6.3). Каталог и товары без
// доступа видны. «Не сохраняются в persist» — правило клиента: сервер отдаёт для этого
// `private, no-store`.

type RouteName = keyof typeof routes;

interface Probe {
  /** Значения `:param` пути. */
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: object;
  /** Ответ пользователю без доступа (только для открытых маршрутов): каталог виден. */
  readonly withoutAccess?: (body: unknown) => void;
  /**
   * Часть ответа без доступа, где имя и id поставщика допустимы (страница товара,
   * §19 п. 17): проверяется отдельно и вырезается перед поиском утечек.
   */
  readonly allowedSupplierRef?: (body: Record<string, unknown>) => Record<string, unknown>;
  /** Ответ пользователю с доступом; для `requiresAccess` обязателен — данные должны прийти. */
  readonly withAccess?: (body: unknown) => void;
}

let ctx: TestContext;
let guest: SignedIn;
let subscriber: SignedIn;
const ids: Record<string, string> = {};
let probes: Record<RouteName, Probe>;

const SUPPLIER_NAME = 'Ателье Квазар';
const SUPPLIER_DESCRIPTION = 'Секретное описание поставщика';
const AVATAR_KEY = 'suppliers/secret-avatar.png';
const CONTACTS = [
  { type: 'telegram', value: 'https://t.me/secret_quasar' },
  { type: 'website', value: 'https://secret-quasar.example' },
  { type: 'vk', value: 'https://vk.com/secret_quasar_vk' },
  { type: 'whatsapp', value: 'https://wa.me/79990001122' },
  { type: 'max', value: 'https://max.ru/secret_quasar_max' },
  { type: 'other', value: 'https://secret-other.example' },
] as const;

/** Что не должно появиться ни в одном ответе пользователю без доступа. */
function secrets(): string[] {
  return [
    SUPPLIER_NAME,
    ids.supplier as string,
    SUPPLIER_DESCRIPTION,
    // Аватар в подписанном URL imgproxy — base64url источника (@tema/storage).
    Buffer.from(`${TEST_IMGPROXY.sourcePrefix}${AVATAR_KEY}`).toString('base64url'),
    ...CONTACTS.map((contact) => contact.value),
    'secret_quasar',
    '79990001122',
  ];
}

function expectNoSupplierData(body: unknown, where: string) {
  const text = JSON.stringify(body);
  for (const secret of secrets()) {
    expect(text, `${where}: в ответе без доступа есть «${secret}»`).not.toContain(secret);
  }
}

beforeAll(async () => {
  ctx = await createTestContext({
    deps: {
      basket: {
        start: async () => ({ id: '10000000-0000-4000-8000-000000000010', status: 'ready' }),
        read: async (owner, id) => ({
          id,
          owner,
          url: 'https://www.wildberries.ru/basket?shareId=fixture',
          key: 'fixture',
          token: 'fixture',
          deadline: Date.now() + 120000,
          status: 'ready',
          phase: 'matching',
          total: 1,
          completed: 1,
          version: (
            await ctx.db
              .selectFrom('app_settings')
              .select('catalog_version')
              .executeTakeFirstOrThrow()
          ).catalog_version,
          ranking_version: RANKING_VERSION,
          items: [
            {
              line_id: '0',
              product_id: '1',
              variant_id: '10',
              quantity: 2,
              ranked: [
                { id: ids.product as string, score: 10 },
                { id: ids.draft as string, score: 9 },
              ],
              selected: ids.product as string,
            },
          ],
        }),
        run: async () => {},
      },
      marketplace: {
        start: async () => ({ id: '10000000-0000-4000-8000-000000000007', status: 'ready' }),
        read: async (owner) => ({
          owner,
          key: 'fixture',
          deadline: Date.now() + 20000,
          status: 'ready',
          version: 1,
          source: {
            marketplace: 'yandex-market',
            product_id: '4715107147',
            canonical_url: 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147',
            key: 'fixture',
            title: 'Платье',
            attributes: {},
            extraction_method: 'json-ld',
            parser_version: '1',
            fetched_at: new Date().toISOString(),
          },
          ranked: [
            { id: ids.product as string, score: 10 },
            { id: ids.draft as string, score: 9 },
          ].filter((row) => row.id),
        }),
        run: async () => {},
        refresh: async (session) => session,
      } satisfies SearchStore,
    },
  });
  await relaxRateLimits(ctx.db);
  const db = ctx.db;
  // Флаги оплаты по умолчанию выключены (§20): шторке оплаты нужны включённые способы.
  await db
    .updateTable('app_settings')
    .set({ yookassa_enabled_in_miniapp: true, stars_enabled: true })
    .execute();
  ids.root = await insertCategory(db, 'Женщинам', null);
  ids.sub = await insertCategory(db, 'Платья', ids.root);
  ids.supplier = await insertSupplier(db, {
    name: SUPPLIER_NAME,
    description: SUPPLIER_DESCRIPTION,
    avatarKey: AVATAR_KEY,
    categoryIds: [ids.root],
    contacts: CONTACTS,
    // «ТОП поставщики недели» [9453]: блок без доступа — тоже 402.
    isTop: true,
  });
  ids.product = await insertProduct(db, {
    title: 'Платье вечернее',
    description: 'Длинное, в пол',
    supplierId: ids.supplier,
    categoryId: ids.sub,
    price: 150_000,
    oldPrice: 200_000,
    isHot: true,
    images: ['products/evening.png'],
  });
  await db
    .insertInto('tiles')
    .values([
      { title: 'Женщинам', target_type: 'category', target_id: ids.root, sort_order: 0 },
      { title: 'Акции', target_type: 'promo', sort_order: 1 },
      { title: 'Поставщики', target_type: 'suppliers', sort_order: 2 },
    ])
    .execute();
  await db
    .insertInto('faq_items')
    .values({
      question: 'Как связаться с поставщиком?',
      answer_blocks: JSON.stringify([{ type: 'paragraph', text: 'Откройте товар.' }]),
    })
    .execute();

  guest = await signIn(ctx);
  subscriber = await signIn(ctx, { access: true });
  // Оба держат поставщика в избранном (у гостя, например, доступ закончился).
  await db
    .insertInto('favorite_suppliers')
    .values([
      { user_id: guest.userId, target_id: ids.supplier },
      { user_id: subscriber.userId, target_id: ids.supplier },
    ])
    .execute();

  const product = ids.product;
  const supplier = ids.supplier;
  const hasProduct = (body: unknown) =>
    expect(productPageSchema.parse(body).items.map((item) => item.id)).toContain(product);

  probes = {
    basketSearchStart: { body: { url: 'https://www.wildberries.ru/basket?shareId=fixture' } },
    basketSearchResult: {
      params: { search_id: '10000000-0000-4000-8000-000000000010' },
      withoutAccess: (body) =>
        expect(
          (body as { items: { candidates: { id: string }[] }[] }).items[0]?.candidates.map(
            (card) => card.id,
          ),
        ).toEqual([product]),
    },
    linkSearchStart: { body: { url: 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147' } },
    linkSearchResult: {
      params: { search_id: '10000000-0000-4000-8000-000000000007' },
      withoutAccess: (body) =>
        expect((body as { items: { id: string }[] }).items.map((item) => item.id)).toContain(
          product,
        ),
    },
    health: {},
    bootstrap: {
      withoutAccess: (body) => {
        const parsed = bootstrapResponseSchema.parse(body);
        expect(parsed.access.state).toBe('inactive');
        expect(parsed.favorites.supplier_ids).toEqual([]);
        expect(parsed.favorites.suppliers).toBe(0);
        expect(parsed.catalog.tiles).toHaveLength(3);
      },
      withAccess: (body) => {
        const parsed = bootstrapResponseSchema.parse(body);
        expect(parsed.favorites.supplier_ids).toEqual([supplier]);
      },
    },
    meSettings: { body: { currency: 'RUB' } },
    tiles: {},
    category: { params: { id: ids.root } },
    categoryProducts: { params: { id: ids.sub }, withoutAccess: hasProduct },
    promoProducts: { withoutAccess: hasProduct },
    hotProducts: { withoutAccess: hasProduct },
    hotList: { withoutAccess: hasProduct },
    product: {
      params: { id: product },
      allowedSupplierRef: (body) => {
        expect(productDetailSchema.parse(body).supplier).toEqual({
          id: supplier,
          name: SUPPLIER_NAME,
        });
        const { supplier: _allowed, ...rest } = body;
        return rest;
      },
    },
    search: {
      // Поиск по имени поставщика (§6.3): без доступа — пусто, с доступом — его товары.
      query: { q: 'Квазар' },
      withoutAccess: (body) => expect(productPageSchema.parse(body).items).toEqual([]),
      withAccess: hasProduct,
    },
    faq: {},
    supplierContacts: {
      params: { id: supplier },
      withAccess: (body) =>
        expect(supplierContactsResponseSchema.parse(body).contacts).toEqual(CONTACTS),
    },
    suppliers: {
      withAccess: (body) =>
        expect(supplierPageSchema.parse(body).items.map((item) => item.id)).toEqual([supplier]),
    },
    topSuppliers: {
      withAccess: (body) =>
        expect(topSuppliersResponseSchema.parse(body).items.map((item) => item.id)).toEqual([
          supplier,
        ]),
    },
    supplier: {
      params: { id: supplier },
      withAccess: (body) =>
        expect(supplierSchema.parse(body).description).toBe(SUPPLIER_DESCRIPTION),
    },
    supplierProducts: { params: { id: supplier }, withAccess: hasProduct },
    favoriteProducts: {},
    addFavoriteProduct: {
      params: { id: product },
      withoutAccess: (body) =>
        expect(favoriteCountsSchema.parse(body)).toEqual({ products: 1, suppliers: 0, total: 1 }),
      withAccess: (body) =>
        expect(favoriteCountsSchema.parse(body)).toEqual({ products: 1, suppliers: 1, total: 2 }),
    },
    removeFavoriteProduct: {
      params: { id: product },
      withoutAccess: (body) => expect(favoriteCountsSchema.parse(body).suppliers).toBe(0),
    },
    favoriteSuppliers: {
      withAccess: (body) =>
        expect(supplierPageSchema.parse(body).items.map((item) => item.id)).toEqual([supplier]),
    },
    addFavoriteSupplier: {
      params: { id: supplier },
      withAccess: (body) => expect(favoriteCountsSchema.parse(body).suppliers).toBe(1),
    },
    removeFavoriteSupplier: {
      params: { id: supplier },
      withAccess: (body) => expect(favoriteCountsSchema.parse(body).suppliers).toBe(0),
    },
    rum: { body: { platform: 'ios', metrics: [{ name: 'LCP', value: 1200 }] } },
    // Форма шторки оплаты (§8.3 п. 1): доступ не нужен — она перед оплатой.
    // Ссылка на оплату картой (§8.3 п. 3): доступ не нужен; в тесте ЮKassa не настроена.
    checkout: {
      withoutAccess: (body) =>
        expect(checkoutResponseSchema.parse(body)).toEqual({ status: 'unavailable' }),
    },
    // Счёт Stars (§8.4 п. 1): доступ не нужен; в тесте Bot API не настроен.
    starsInvoice: {
      withoutAccess: (body) =>
        expect(starsInvoiceResponseSchema.parse(body)).toEqual({ status: 'unavailable' }),
    },
    // «Настройки» и «Отменить подписку» (§6.2, 376-ФЗ): доступ не нужен [9327].
    billing: {
      withoutAccess: (body) => expect(billingStatusSchema.parse(body).status).toBe('inactive'),
    },
    autorenew: {
      body: { enabled: false },
      withoutAccess: (body) => expect(billingStatusSchema.parse(body).auto_renew).toBe(false),
    },
    checkoutData: {
      body: {
        email: ' Buyer@Example.com ',
        accept_offer_autopay: true,
        accept_pd_processing: true,
      },
      withoutAccess: (body) => expect(paywallSchema.parse(body).email_form_required).toBe(false),
    },
  } satisfies Record<RouteName, Probe>;
});

afterAll(async () => {
  await ctx?.close();
});

function send(user: SignedIn, name: RouteName) {
  const contract = routes[name];
  const probe = probes[name];
  const path = contract.path.replace(/:(\w+)/g, (_match, key: string) => {
    const value = probe.params?.[key];
    if (value === undefined) throw new Error(`${name}: в probes нет параметра :${key}`);
    return value;
  });
  const headers: Record<string, string> = {};
  if (contract.auth === 'session') headers.authorization = bearerAuthorization(user.token);
  if (contract.auth === 'init_data') headers.authorization = tmaAuthorization(user.initData);
  return ctx.app.inject({
    method: contract.method,
    url: withQuery(path, probe.query ?? {}),
    headers,
    ...(probe.body === undefined ? {} : { payload: probe.body }),
  });
}

const ROUTE_NAMES = Object.keys(routes) as RouteName[];

describe('реестр маршрутов', () => {
  it('у каждого маршрута Mini App есть пример запроса, и API его зарегистрировал', () => {
    expect(Object.keys(probes).sort()).toEqual([...ROUTE_NAMES].sort());
    for (const name of ROUTE_NAMES) {
      const { method, path } = routes[name];
      expect(ctx.app.hasRoute({ method, url: path }), `${method} ${path}`).toBe(true);
    }
  });

  it('и наоборот: каждый маршрут Mini App, который зарегистрировал API, — из реестра routes', () => {
    // Маршрут с контрактом вне `routes` (или вовсе без контракта) не попал бы в пробы ниже, и
    // платные данные могли бы уйти мимо теста (§18 п. 8: «ни в одном ответе»). Исключения:
    // HEAD (Fastify добавляет его к GET сам), admin API (свой реестр adminRoutes, проверка —
    // test/admin/auth.test.ts), маршруты только для тестов (test/helpers.ts), вебхуки
    // провайдеров (не Mini App: IP allowlist, test/billing-webhook.test.ts) и всё вне /api:
    // Caddy наружу отдаёт с app.<domain> только /api и /pay, с <domain> — страницы лендинга
    // (`/`, `/offer`, `/privacy`: тариф и документы, без данных поставщиков — test/landing.test.ts),
    // а GET /metrics — внутренний (src/metrics.ts).
    const known = new Set(Object.values(routes).map((route) => `${route.method} ${route.path}`));
    const miniApp = registeredRoutes(ctx.app).filter(
      (route) =>
        route.method !== 'HEAD' &&
        route.url.startsWith('/api/') &&
        !route.url.startsWith('/api/admin/') &&
        !route.url.startsWith('/api/webhooks/') &&
        !route.url.startsWith('/api/v1/__test/'),
    );
    expect(miniApp.length).toBeGreaterThanOrEqual(ROUTE_NAMES.length);
    const outside = miniApp
      .map((route) => `${route.method} ${route.url}`)
      .filter((route) => !known.has(route));
    expect(outside).toEqual([]);
  });

  it('у маршрута с requiresAccess описано, что должно прийти с доступом', () => {
    for (const name of ROUTE_NAMES) {
      if (routes[name].requiresAccess) expect(probes[name].withAccess, name).toBeDefined();
    }
  });
});

describe('без доступа (§6.2 правила paywall 1, 3, 5)', () => {
  it.each(ROUTE_NAMES)('%s', async (name) => {
    const contract = routes[name];
    const response = await send(guest, name);
    const where = `${contract.method} ${contract.path}`;

    if (contract.requiresAccess) {
      expect(response.statusCode, where).toBe(402);
      expect(response.headers['cache-control'], where).toBe('private, no-store');
      const body = paymentRequiredResponseSchema.parse(response.json());
      // Данные шторки оплаты [решение 11]: цены ₽ и ⭐, способы, форма email.
      expect(body.paywall.plan).toMatchObject({ price_rub: 49_900, price_xtr: 299 });
      expect(body.paywall.methods).toEqual(['yookassa']);
      expect(body.paywall.email_form_required).toBe(true);
      expectNoSupplierData(body, where);
      return;
    }

    expect(response.statusCode, `${where}: ${response.body}`).toBeGreaterThanOrEqual(200);
    expect(response.statusCode, where).toBeLessThan(300);
    let body = response.json() as unknown;
    const probe: Probe = probes[name];
    probe.withoutAccess?.(body);
    if (probe.allowedSupplierRef !== undefined) {
      body = probe.allowedSupplierRef(body as Record<string, unknown>);
    }
    expectNoSupplierData(body, where);
  });

  it('обработчики платных маршрутов не вызывались: ни журнала контактов, ни правок избранного', async () => {
    const reveals = await ctx.db
      .selectFrom('contact_reveals')
      .select('id')
      .where('user_id', '=', guest.userId)
      .execute();
    expect(reveals).toEqual([]);
    // Строка из beforeAll на месте: DELETE без доступа до обработчика не дошёл.
    const favorites = await ctx.db
      .selectFrom('favorite_suppliers')
      .select('target_id')
      .where('user_id', '=', guest.userId)
      .execute();
    expect(favorites).toEqual([{ target_id: ids.supplier }]);
  });
});

describe('с доступом (триал, §8.1)', () => {
  it.each(ROUTE_NAMES)('%s', async (name) => {
    const contract = routes[name];
    const response = await send(subscriber, name);
    const where = `${contract.method} ${contract.path}`;
    expect(response.statusCode, `${where}: ${response.body}`).toBeGreaterThanOrEqual(200);
    expect(response.statusCode, where).toBeLessThan(300);
    if (contract.requiresAccess) {
      expect(response.headers['cache-control'], where).toBe('private, no-store');
    }
    const probe: Probe = probes[name];
    probe.withAccess?.(response.json());
  });

  it('открытие контактов записано в журнал', async () => {
    const reveals = await ctx.db
      .selectFrom('contact_reveals')
      .select('supplier_id')
      .where('user_id', '=', subscriber.userId)
      .execute();
    expect(reveals).toEqual([{ supplier_id: ids.supplier }]);
  });
});
