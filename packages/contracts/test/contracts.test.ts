import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  ADMIN_PAGE_SIZE_MAX,
  adminCategoryReorderRoute,
  adminLoginBodySchema,
  adminPageWindow,
  adminPlanUpdateSchema,
  adminProductCreateSchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  adminRoutes,
  adminSettingsUpdateSchema,
  adminSupplierCreateSchema,
  adminSupplierListQuerySchema,
  adminSupplierUpdateSchema,
  adminTileCreateSchema,
  bearerAuthorization,
  bootstrapResponseSchema,
  bootstrapRoute,
  contactSchema,
  decodeCursor,
  defineRoute,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  encodeCursor,
  errorBody,
  errorResponseSchema,
  favoriteProductsQuerySchema,
  healthResponseSchema,
  PAGE_SIZE_MAX,
  parseAuthorization,
  paymentRequiredResponseSchema,
  productCardSchema,
  productDetailSchema,
  productListQuerySchema,
  RUM_METRICS,
  routes,
  rumBodySchema,
  searchQuerySchema,
  supplierContactsResponseSchema,
  supplierListQuerySchema,
  supplierSchema,
  TOP_SUPPLIERS_LIMIT,
  tmaAuthorization,
  topSuppliersResponseSchema,
  UPLOAD_MAX_PARTS,
  uploadSignBodySchema,
} from '../src/index.ts';

const TOKEN = 'kZ3vT9qX2mW7pL4nR8sY1bC6dF0gH5jK-_aE3uI9oPq';
const UUID_A = '01926f3e-8c2a-7b3e-9f4a-1234567890ab';
const UUID_B = '01926f3e-8c2a-7b3e-9f4a-1234567890ac';
const IMG = '/img/sig/card:x2/bG9jYWw6Ly8vdGVzdC9wcm9kdWN0LnBuZw.avif';
const SOURCES = { avif: { x2: IMG, x3: IMG }, webp: { x2: IMG, x3: IMG } };

const PAYWALL = {
  plan: {
    title: 'Подписка {BRAND}',
    period_label: '/мес',
    price_rub: 49900,
    price_xtr: 299,
    period_days: 30,
    trial_days: 30,
  },
  methods: ['yookassa', 'stars'],
  email_form_required: true,
};

/** Пример ответа bootstrap в том виде, в каком он идёт по проводу. */
const BOOTSTRAP_EXAMPLE = {
  session: { token: TOKEN, expires_at: '2026-09-27T12:00:00.000Z' },
  user: {
    id: UUID_A,
    currency: 'RUB',
    identity: {
      platform: 'telegram',
      username: 'vdkfrost',
      first_name: 'Vladislav',
      last_name: null,
      language_code: 'ru',
      avatar: { ...SOURCES, width: 640, height: 640, thumbhash: 'AQID' },
    },
  },
  bot_started: false,
  allows_write_to_pm: true,
  access: {
    state: 'trial',
    until: '2026-10-27T05:29:00.000Z',
    trial: { started_at: '2026-09-27T05:29:00.000Z', ends_at: '2026-10-27T05:29:00.000Z' },
  },
  favorites: {
    products: 2,
    suppliers: 0,
    total: 2,
    product_ids: [UUID_A, UUID_B],
    supplier_ids: [],
  },
  catalog: {
    version: 7,
    tiles: [
      {
        id: UUID_A,
        title: 'Женщинам',
        image: SOURCES,
        target: { type: 'category', category_id: UUID_B },
      },
      { id: UUID_B, title: 'Акции', image: null, target: { type: 'promo' } },
    ],
    categories: [{ id: UUID_B, title: 'Женщинам', children: [{ id: UUID_A, title: 'Платья' }] }],
  },
  fx: { kzt_per_rub: 5.24, date: '2026-09-27' },
  payments: PAYWALL,
};

describe('bootstrap', () => {
  it('парсит пример ответа', () => {
    expect(bootstrapResponseSchema.parse(BOOTSTRAP_EXAMPLE)).toEqual(BOOTSTRAP_EXAMPLE);
  });

  it('без доступа: access inactive без until и триала, курса ещё нет', () => {
    const value = {
      ...BOOTSTRAP_EXAMPLE,
      access: { state: 'inactive', until: null, trial: null },
      fx: null,
    };
    expect(bootstrapResponseSchema.parse(value)).toEqual(value);
  });

  it('фото профиля (§5.4): null — фото нет; поле обязательно', () => {
    const { avatar, ...withoutField } = BOOTSTRAP_EXAMPLE.user.identity;
    expect(avatar).not.toBeNull();
    const withIdentity = (identity: object) => ({
      ...BOOTSTRAP_EXAMPLE,
      user: { ...BOOTSTRAP_EXAMPLE.user, identity },
    });
    const noPhoto = withIdentity({ ...withoutField, avatar: null });
    expect(bootstrapResponseSchema.parse(noPhoto)).toEqual(noPhoto);
    expect(bootstrapResponseSchema.safeParse(withIdentity(withoutField)).success).toBe(false);
  });

  it('срезает поля, которых нет в контракте (например, external_id)', () => {
    const withExtra = {
      ...BOOTSTRAP_EXAMPLE,
      user: {
        ...BOOTSTRAP_EXAMPLE.user,
        identity: { ...BOOTSTRAP_EXAMPLE.user.identity, external_id: '279058397' },
      },
    };
    const parsed = bootstrapResponseSchema.parse(withExtra);
    expect(parsed.user.identity).not.toHaveProperty('external_id');
  });

  it('отвергает неверную валюту, платформу, id, дату, плитку и способ оплаты', () => {
    const bad = [
      { ...BOOTSTRAP_EXAMPLE, user: { ...BOOTSTRAP_EXAMPLE.user, currency: 'USD' } },
      { ...BOOTSTRAP_EXAMPLE, user: { ...BOOTSTRAP_EXAMPLE.user, id: '42' } },
      {
        ...BOOTSTRAP_EXAMPLE,
        user: {
          ...BOOTSTRAP_EXAMPLE.user,
          identity: { ...BOOTSTRAP_EXAMPLE.user.identity, platform: 'vk' },
        },
      },
      { ...BOOTSTRAP_EXAMPLE, session: { token: TOKEN, expires_at: 'tomorrow' } },
      { ...BOOTSTRAP_EXAMPLE, session: { token: 'short', expires_at: '2026-09-27T12:00:00Z' } },
      { ...BOOTSTRAP_EXAMPLE, access: { state: 'active', until: null, trial: null } },
      {
        ...BOOTSTRAP_EXAMPLE,
        catalog: {
          ...BOOTSTRAP_EXAMPLE.catalog,
          tiles: [{ id: UUID_A, title: 'x', image: null, target: { type: 'category' } }],
        },
      },
      { ...BOOTSTRAP_EXAMPLE, payments: { ...PAYWALL, methods: ['paypal'] } },
      { ...BOOTSTRAP_EXAMPLE, fx: { kzt_per_rub: 0, date: '2026-09-27' } },
    ];
    for (const value of bad) {
      expect(bootstrapResponseSchema.safeParse(value).success).toBe(false);
    }
  });

  it('маршрут: initData, без requiresAccess, 401 в едином формате ошибки', () => {
    expect(bootstrapRoute).toMatchObject({
      method: 'GET',
      path: '/api/v1/bootstrap',
      auth: 'init_data',
      requiresAccess: false,
    });
    expect(bootstrapRoute.schema.response[401]).toBe(errorResponseSchema);
  });
});

describe('health', () => {
  it('парсит пример ответа', () => {
    const example = { status: 'fail', checks: { postgres: 'ok', valkey: 'fail' } };
    expect(healthResponseSchema.parse(example)).toEqual(example);
  });
});

describe('ошибки', () => {
  it('единый формат { error: { code, message } }', () => {
    const body = errorBody('init_data_expired', 'auth_date старше порога');
    expect(errorResponseSchema.parse(body)).toEqual({
      error: { code: 'init_data_expired', message: 'auth_date старше порога' },
    });
    expect(errorResponseSchema.safeParse({ error: { code: 'teapot', message: '' } }).success).toBe(
      false,
    );
  });

  it('ошибки полей формы админки — в fields', () => {
    const body = errorBody('bad_request', 'проверка', { old_price_rub: 'меньше цены' });
    expect(errorResponseSchema.parse(body).error.fields).toEqual({ old_price_rub: 'меньше цены' });
  });

  it('у каждого кода есть HTTP-статус; 402 — payment_required', () => {
    expect(Object.keys(ERROR_HTTP_STATUS).sort()).toEqual([...ERROR_CODES].sort());
    expect(ERROR_HTTP_STATUS.payment_required).toBe(402);
    expect(ERROR_HTTP_STATUS.init_data_invalid).toBe(401);
    expect(ERROR_HTTP_STATUS.init_data_expired).toBe(401);
    expect(ERROR_HTTP_STATUS.invalid_credentials).toBe(401);
    expect(ERROR_HTTP_STATUS.forbidden).toBe(403);
    expect(ERROR_HTTP_STATUS.conflict).toBe(409);
  });

  it('402: код payment_required и данные шторки оплаты', () => {
    const body = {
      error: { code: 'payment_required', message: 'нужен доступ' },
      paywall: PAYWALL,
    };
    expect(paymentRequiredResponseSchema.parse(body)).toEqual(body);
    expect(
      paymentRequiredResponseSchema.safeParse({ ...body, error: { ...body.error, code: 'x' } })
        .success,
    ).toBe(false);
    expect(paymentRequiredResponseSchema.safeParse({ error: body.error }).success).toBe(false);
  });
});

describe('Authorization', () => {
  it('tma <initDataRaw> туда и обратно', () => {
    const raw = 'user=%7B%22id%22%3A1%7D&auth_date=1790427091&hash=abc';
    expect(parseAuthorization(tmaAuthorization(raw))).toEqual({ scheme: 'tma', initDataRaw: raw });
  });

  it('Bearer <token> туда и обратно, схема без учёта регистра', () => {
    expect(parseAuthorization(bearerAuthorization(TOKEN))).toEqual({
      scheme: 'bearer',
      token: TOKEN,
    });
    expect(parseAuthorization(`bearer ${TOKEN}`)).toEqual({ scheme: 'bearer', token: TOKEN });
    expect(parseAuthorization(`TMA a=1`)).toEqual({ scheme: 'tma', initDataRaw: 'a=1' });
  });

  it('всё остальное → null (сервер отвечает 401)', () => {
    for (const header of [
      undefined,
      null,
      '',
      'tma',
      'tma ',
      'Basic dXNlcjpwYXNz',
      'Bearer short',
      `Bearer ${TOKEN} extra`,
      `Bearer ${TOKEN}!`,
    ]) {
      expect(parseAuthorization(header), String(header)).toBeNull();
    }
  });
});

describe('defineRoute', () => {
  const ok = z.object({ ok: z.boolean() });

  it('requiresAccess требует сессию и ответ 402', () => {
    expect(() =>
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'init_data',
        requiresAccess: true,
        schema: { response: { 200: ok, 402: errorResponseSchema } },
      }),
    ).toThrow(/session/);
    expect(() =>
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'session',
        requiresAccess: true,
        schema: { response: { 200: ok } },
      }),
    ).toThrow(/402/);
    expect(
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'session',
        requiresAccess: true,
        schema: { response: { 200: ok, 402: errorResponseSchema } },
      }).requiresAccess,
    ).toBe(true);
  });

  it('путь только под /api/', () => {
    expect(() =>
      defineRoute({
        method: 'GET',
        // @ts-expect-error — тип тоже не пускает путь вне /api/
        path: '/v1/x',
        auth: 'none',
        requiresAccess: false,
        schema: { response: { 200: ok } },
      }),
    ).toThrow(/\/api\//);
  });

  it('админка: только /api/admin/, непустые роли; под /api/admin/ — только admin или none', () => {
    const base = {
      method: 'GET',
      requiresAccess: false,
      schema: { response: { 200: ok } },
    } as const;
    expect(() =>
      defineRoute({ ...base, path: '/api/v1/x', auth: 'admin', adminRoles: ['admin'] }),
    ).toThrow(/\/api\/admin\//);
    expect(() => defineRoute({ ...base, path: '/api/admin/v1/x', auth: 'admin' })).toThrow(
      /adminRoles/,
    );
    expect(() =>
      defineRoute({ ...base, path: '/api/admin/v1/x', auth: 'admin', adminRoles: [] }),
    ).toThrow(/adminRoles/);
    expect(() =>
      defineRoute({ ...base, path: '/api/v1/x', auth: 'session', adminRoles: ['admin'] }),
    ).toThrow(/adminRoles/);
    expect(() => defineRoute({ ...base, path: '/api/admin/v1/x', auth: 'session' })).toThrow(
      /admin/,
    );
    expect(
      defineRoute({ ...base, path: '/api/admin/v1/x', auth: 'admin', adminRoles: ['moderator'] })
        .adminRoles,
    ).toEqual(['moderator']);
  });
});

// ─── Paywall на уровне контрактов (§6.2, правила 1–5; §18.8) ────────────────

/** Все zod-схемы, достижимые из `schema` (поля объектов, элементы, варианты, обёртки). */
function reachable(schema: z.ZodType): Set<unknown> {
  const seen = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    if (value instanceof z.ZodType) {
      seen.add(value);
      visit((value as unknown as { _zod: { def: unknown } })._zod.def);
      return;
    }
    seen.add(value);
    for (const item of Array.isArray(value) ? value : Object.values(value)) visit(item);
  };
  visit(schema);
  return seen;
}

describe('paywall: контракты маршрутов Mini App', () => {
  // §6.2, колонка «Доступ», и §19 п. 17.
  const PAID = [
    'GET /api/v1/favorites/suppliers',
    'DELETE /api/v1/favorites/suppliers/:id',
    'PUT /api/v1/favorites/suppliers/:id',
    'GET /api/v1/suppliers',
    'GET /api/v1/suppliers/top',
    'GET /api/v1/suppliers/:id',
    'POST /api/v1/suppliers/:id/contacts',
    'GET /api/v1/suppliers/:id/products',
  ];

  it('requiresAccess — ровно у маршрутов поставщиков и избранных поставщиков', () => {
    const paid = Object.values(routes)
      .filter((route) => route.requiresAccess)
      .map((route) => `${route.method} ${route.path}`)
      .sort();
    expect(paid).toEqual([...PAID].sort());
  });

  it('у платных маршрутов 402 — схема шторки оплаты', () => {
    for (const route of Object.values(routes).filter((r) => r.requiresAccess)) {
      const response = route.schema.response as Record<number, z.ZodType>;
      expect(response[402], route.path).toBe(paymentRequiredResponseSchema);
    }
  });

  it('ответы маршрутов без доступа не содержат поставщиков и контакты', () => {
    const forbidden = [supplierSchema, contactSchema, supplierContactsResponseSchema];
    // Контроль обхода: у платных маршрутов эти схемы находятся.
    expect(reachable(routes.suppliers.schema.response[200]).has(supplierSchema)).toBe(true);
    expect(reachable(routes.supplierContacts.schema.response[200]).has(contactSchema)).toBe(true);
    for (const route of Object.values(routes).filter((r) => !r.requiresAccess)) {
      const response = route.schema.response as Record<number, z.ZodType>;
      for (const [status, schema] of Object.entries(response)) {
        const all = reachable(schema);
        for (const schemaOfPaid of forbidden) {
          expect(all.has(schemaOfPaid), `${route.method} ${route.path} → ${status}`).toBe(false);
        }
      }
    }
  });

  it('DTO товара без is_favorite (§6.2), у карточки товара — только имя и id поставщика', () => {
    expect(Object.keys(productCardSchema.shape)).not.toContain('is_favorite');
    expect(Object.keys(productDetailSchema.shape)).not.toContain('is_favorite');
    expect(Object.keys(productDetailSchema.shape.supplier.shape).sort()).toEqual(['id', 'name']);
  });

  it('все маршруты Mini App — под /api/v1 или /api/health, уникальны', () => {
    const keys = Object.values(routes).map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const route of Object.values(routes)) {
      expect(route.path).toMatch(/^\/api\/(v1\/|health$)/);
      expect(route.auth).not.toBe('admin');
    }
  });
});

describe('админка: реестр маршрутов', () => {
  it('все под /api/admin/v1, с ролью; без сессии — только вход', () => {
    const list = Object.values(adminRoutes);
    expect(list.length).toBeGreaterThan(40);
    const keys = list.map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const route of list) {
      expect(route.path.startsWith('/api/admin/v1/')).toBe(true);
      expect(route.requiresAccess).toBe(false);
    }
    expect(list.filter((route) => route.auth === 'none').map((route) => route.path)).toEqual([
      '/api/admin/v1/auth/login',
    ]);
  });

  it('настройки, тариф, пользователи и журнал — только admin', () => {
    for (const route of Object.values(adminRoutes)) {
      if (/\/(settings|plans|users|audit)/.test(route.path)) {
        expect(route.adminRoles, route.path).toEqual(['admin']);
      }
    }
    expect(adminCategoryReorderRoute.adminRoles).toEqual(['admin', 'moderator']);
  });
});

// ─── Параметры запросов ────────────────────────────────────────────────────

describe('пагинация (§6.2: keyset, ≤ 30)', () => {
  it('курсор: значения ключа туда и обратно, base64url', () => {
    const values = ['2026-09-27T05:29:00.000Z', 49900, UUID_A, null, true];
    const cursor = encodeCursor(values);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor)).toEqual(values);
    // Кириллица в значении (например, имя поставщика в ключе сортировки).
    expect(decodeCursor(encodeCursor(['🧸 Мир', 1]))).toEqual(['🧸 Мир', 1]);
  });

  it('битый курсор → null', () => {
    for (const cursor of ['', '***', 'bm90IGpzb24', encodeCursor([]).replace(/.$/, '!')]) {
      expect(decodeCursor(cursor), cursor).toBeNull();
    }
    // JSON, но не массив примитивов.
    const object = btoa(JSON.stringify({ a: 1 })).replace(/=+$/, '');
    expect(decodeCursor(object)).toBeNull();
    const nested = btoa(JSON.stringify([[1]])).replace(/=+$/, '');
    expect(decodeCursor(nested)).toBeNull();
  });

  it('limit 1…30 (по умолчанию 30), sort по умолчанию new', () => {
    expect(productListQuerySchema.parse({})).toEqual({ limit: PAGE_SIZE_MAX, sort: 'new' });
    expect(productListQuerySchema.parse({ limit: '10', sort: 'price_desc' })).toMatchObject({
      limit: 10,
      sort: 'price_desc',
    });
    expect(productListQuerySchema.safeParse({ limit: '31' }).success).toBe(false);
    expect(productListQuerySchema.safeParse({ sort: 'popular' }).success).toBe(false);
  });

  it('поиск: от 2 символов после trim (§19 п. 38)', () => {
    expect(searchQuerySchema.parse({ q: '  рубашка ' }).q).toBe('рубашка');
    expect(searchQuerySchema.safeParse({ q: ' р ' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({}).success).toBe(false);
  });

  it('избранное: пустой ?q= — как без поиска', () => {
    expect(favoriteProductsQuerySchema.parse({ q: '' })).toEqual({ limit: 30, sort: 'new' });
    expect(favoriteProductsQuerySchema.parse({ q: ' пла ' }).q).toBe('пла');
  });

  it('поставщики: ?categories= через запятую или повтором, пусто — все', () => {
    expect(supplierListQuerySchema.parse({}).categories).toEqual([]);
    expect(supplierListQuerySchema.parse({ categories: '' }).categories).toEqual([]);
    expect(supplierListQuerySchema.parse({ categories: `${UUID_A},${UUID_B}` }).categories).toEqual(
      [UUID_A, UUID_B],
    );
    expect(supplierListQuerySchema.parse({ categories: [UUID_A, UUID_B] }).categories).toEqual([
      UUID_A,
      UUID_B,
    ]);
    expect(supplierListQuerySchema.safeParse({ categories: 'x' }).success).toBe(false);
  });

  it('ТОП поставщиков [9453]: не больше трёх, без курсора', () => {
    const supplier = { id: UUID_A, name: 'Поставщик', description: null, avatar: null };
    expect(TOP_SUPPLIERS_LIMIT).toBe(3);
    const three = { items: Array.from({ length: 3 }, () => supplier) };
    expect(topSuppliersResponseSchema.parse(three)).toEqual(three);
    const four = { items: Array.from({ length: 4 }, () => supplier) };
    expect(topSuppliersResponseSchema.safeParse(four).success).toBe(false);
  });
});

describe('админка: схемы', () => {
  it('список: _start/_end/_sort/_order, окно не больше 100', () => {
    const query = adminProductListQuerySchema.parse({
      _start: '20',
      _end: '40',
      _sort: 'price_rub',
      _order: 'desc',
      status: 'published',
      is_hot: 'true',
      q: '',
    });
    expect(query).toMatchObject({
      _start: 20,
      _end: 40,
      _sort: 'price_rub',
      _order: 'desc',
      status: 'published',
      is_hot: true,
    });
    expect(query.q).toBeUndefined();
    expectTypeOf(query.status).toEqualTypeOf<'draft' | 'published' | 'archived' | undefined>();
    expect(adminPageWindow(query)).toEqual({ offset: 20, limit: 20 });
    expect(adminPageWindow(adminProductListQuerySchema.parse({}))).toEqual({
      offset: 0,
      limit: 25,
    });
    expect(
      adminProductListQuerySchema.safeParse({ _start: '0', _end: String(ADMIN_PAGE_SIZE_MAX + 1) })
        .success,
    ).toBe(false);
    expect(adminProductListQuerySchema.safeParse({ _start: '10', _end: '5' }).success).toBe(false);
    expect(adminProductListQuerySchema.safeParse({ _sort: 'password' }).success).toBe(false);
  });

  it('товар: старая цена строго больше цены', () => {
    const base = { supplier_id: UUID_A, category_id: UUID_B, title: 'Платье', price_rub: 99900 };
    expect(adminProductCreateSchema.parse(base)).toMatchObject({
      status: 'draft',
      is_hot: false,
      old_price_rub: null,
      description: null,
    });
    expect(adminProductCreateSchema.safeParse({ ...base, old_price_rub: 99900 }).success).toBe(
      false,
    );
    expect(adminProductUpdateSchema.safeParse({ price_rub: 100, old_price_rub: 50 }).success).toBe(
      false,
    );
    // Только старая цена — сверит CHECK в БД с текущей ценой.
    expect(adminProductUpdateSchema.safeParse({ old_price_rub: 50 }).success).toBe(true);
  });

  it('поставщик: «ТОП недели» [9453] выключен по умолчанию, фильтр списка — true/false', () => {
    expect(adminSupplierCreateSchema.parse({ name: 'Поставщик' })).toMatchObject({
      is_active: true,
      is_top: false,
    });
    expect(adminSupplierUpdateSchema.parse({ is_top: true })).toEqual({ is_top: true });
    expect(adminSupplierListQuerySchema.parse({ is_top: 'false' })).toMatchObject({
      is_top: false,
    });
    expect(adminSupplierListQuerySchema.safeParse({ is_top: 'yes' }).success).toBe(false);
  });

  it('плитка: target_id только для category', () => {
    expect(adminTileCreateSchema.safeParse({ title: 'Акции', target_type: 'promo' }).success).toBe(
      true,
    );
    expect(adminTileCreateSchema.safeParse({ title: 'x', target_type: 'category' }).success).toBe(
      false,
    );
    expect(
      adminTileCreateSchema.safeParse({ title: 'x', target_type: 'promo', target_id: UUID_A })
        .success,
    ).toBe(false);
  });

  it('вход: email в нижнем регистре, TOTP — 6 цифр', () => {
    expect(
      adminLoginBodySchema.parse({ email: ' Admin@Example.RU ', password: 'p', totp: '012345' })
        .email,
    ).toBe('admin@example.ru');
    expect(
      adminLoginBodySchema.safeParse({ email: 'a@b.ru', password: 'p', totp: '12345' }).success,
    ).toBe(false);
  });

  it('настройки: наценка с шагом 0,01%', () => {
    expect(adminSettingsUpdateSchema.safeParse({ kzt_markup_percent: 13.35 }).success).toBe(true);
    expect(adminSettingsUpdateSchema.safeParse({ kzt_markup_percent: 13.355 }).success).toBe(false);
    expect(adminSettingsUpdateSchema.safeParse({ catalog_version: 5 }).data).toEqual({});
  });

  it('Stars нельзя включить настройками', () => {
    expect(adminSettingsUpdateSchema.safeParse({ stars_enabled: true }).success).toBe(false);
    expect(adminSettingsUpdateSchema.parse({ stars_enabled: false })).toEqual({
      stars_enabled: false,
    });
  });

  it('тариф: правится цена картой, триал только 0; цена Stars, период, название и подпись — только чтение', () => {
    expect(
      adminPlanUpdateSchema.parse({
        price_rub: 49_900,
        price_xtr: 299,
        trial_days: 0,
        period_days: 7,
        title: 'Другое',
        period_label: '/нед',
      }),
    ).toEqual({ price_rub: 49_900, trial_days: 0 });
    expect(adminPlanUpdateSchema.parse({ price_xtr: 0 })).toEqual({});
    expect(adminPlanUpdateSchema.safeParse({ trial_days: -1 }).success).toBe(false);
    expect(adminPlanUpdateSchema.safeParse({ trial_days: 30 }).success).toBe(false);
  });

  it('загрузки: операции Uppy, ключи только под uploads/', () => {
    expect(
      uploadSignBodySchema.safeParse({
        operation: 'upload_part',
        key: 'uploads/0192.jpg',
        upload_id: 'u',
        part_number: 1,
      }).success,
    ).toBe(true);
    // 32 МиБ частями по 5 МиБ — не больше 7 частей (UPLOAD_MAX_PARTS), дальше подписи нет.
    expect(UPLOAD_MAX_PARTS).toBe(7);
    const part = (part_number: number) =>
      uploadSignBodySchema.safeParse({
        operation: 'upload_part',
        key: 'uploads/0192.jpg',
        upload_id: 'u',
        part_number,
      });
    expect(part(UPLOAD_MAX_PARTS).success).toBe(true);
    expect(part(UPLOAD_MAX_PARTS + 1).error?.issues[0]?.message).toBe(
      'не больше 7 частей (файл до 32 МБ)',
    );
    for (const key of ['products/x.jpg', 'uploads/../secret', 'uploads/']) {
      expect(
        uploadSignBodySchema.safeParse({ operation: 'abort_multipart', key, upload_id: 'u' })
          .success,
        key,
      ).toBe(false);
    }
  });
});

describe('RUM (§5.3)', () => {
  const body = {
    platform: 'ios',
    metrics: [
      { name: 'LCP', value: 1234.5 },
      { name: 'CLS', value: 0.02 },
    ],
  };

  it('метрики web-vitals по клиенту Telegram', () => {
    expect(rumBodySchema.parse(body)).toEqual(body);
    expect(routes.rum).toMatchObject({ method: 'POST', path: '/api/v1/rum', auth: 'session' });
  });

  it.each([
    ['неизвестный клиент — метка Prometheus не из списка', { ...body, platform: 'tvos' }],
    ['неизвестная метрика', { ...body, metrics: [{ name: 'FID', value: 10 }] }],
    ['отрицательное значение', { ...body, metrics: [{ name: 'LCP', value: -1 }] }],
    ['значение больше 10 минут', { ...body, metrics: [{ name: 'LCP', value: 600_001 }] }],
    ['пустой пакет', { ...body, metrics: [] }],
    [
      'пакет длиннее списка метрик',
      { ...body, metrics: [...RUM_METRICS, 'LCP'].map((name) => ({ name, value: 1 })) },
    ],
  ])('отказ: %s', (_, invalid) => {
    expect(rumBodySchema.safeParse(invalid).success).toBe(false);
  });
});
