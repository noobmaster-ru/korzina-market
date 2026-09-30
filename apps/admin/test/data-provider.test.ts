import {
  adminCategoryCreateSchema,
  adminCategoryListQuerySchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  adminSettingsUpdateSchema,
  adminSupplierListQuerySchema,
  adminUserListQuerySchema,
  reorderBodySchema,
} from '@tema/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_PAGE_SIZE_MAX,
  createDataProvider,
  filterQuery,
  pageQuery,
  sortQuery,
} from '../src/api/data-provider.ts';
import { AdminApiError, createAdminHttp } from '../src/api/http.ts';
import { SINGLETON_ID } from '../src/api/resources.ts';
import { apiError, fakeFetch, ids, json, type RecordedRequest } from './helpers.ts';

function provider(respond: (request: RecordedRequest) => Response | Promise<Response>) {
  const api = fakeFetch(respond);
  return { dp: createDataProvider(createAdminHttp({ fetch: api.fetch })), requests: api.requests };
}

describe('параметры списка', () => {
  it('страница Refine → _start/_end (с 0, _end не включая)', () => {
    expect(pageQuery({ currentPage: 1, pageSize: 10 })).toEqual({ _start: 0, _end: 10 });
    expect(pageQuery({ currentPage: 3, pageSize: 25 })).toEqual({ _start: 50, _end: 75 });
    expect(pageQuery(undefined)).toEqual({ _start: 0, _end: 10 });
    // Больше ADMIN_PAGE_SIZE_MAX admin API не отдаёт (400) — окно ограничивается.
    expect(pageQuery({ currentPage: 2, pageSize: 500 })).toEqual({ _start: 100, _end: 200 });
  });

  it('сортировка — только первое поле', () => {
    expect(sortQuery(undefined)).toEqual({});
    expect(
      sortQuery([
        { field: 'price_rub', order: 'desc' },
        { field: 'title', order: 'asc' },
      ]),
    ).toEqual({ _sort: 'price_rub', _order: 'desc' });
  });

  it('фильтры eq/contains → поле=значение, пустые пропускаются', () => {
    expect(
      filterQuery([
        { field: 'q', operator: 'contains', value: 'чай' },
        { field: 'status', operator: 'eq', value: 'published' },
        { field: 'is_hot', operator: 'eq', value: true },
        { field: 'supplier_id', operator: 'eq', value: undefined },
        { field: 'category_id', operator: 'eq', value: '' },
        { field: 'has_old_price', operator: 'eq', value: [] },
      ]),
    ).toEqual({ q: 'чай', status: 'published', is_hot: true });
  });

  it('операторы, которых нет в admin API, — ошибка, а не молча пропущенный фильтр', () => {
    expect(() => filterQuery([{ field: 'price_rub', operator: 'gte', value: 100 }])).toThrow(
      /price_rub gte/,
    );
    expect(() =>
      filterQuery([{ operator: 'or', value: [{ field: 'q', operator: 'eq', value: 'a' }] }]),
    ).toThrow(/составные/);
    expect(() => filterQuery([{ field: 'status', operator: 'eq', value: ['draft'] }])).toThrow(
      /одно значение/,
    );
  });
});

describe('getList', () => {
  it('запрос проходит схему контракта, ответ {items,total} → {data,total}', async () => {
    const product = { id: ids.a, title: 'Чай' };
    const { dp, requests } = provider(() => json(200, { items: [product], total: 41 }));
    const result = await dp.getList({
      resource: 'products',
      pagination: { currentPage: 2, pageSize: 20 },
      sorters: [{ field: 'created_at', order: 'desc' }],
      filters: [
        { field: 'q', operator: 'eq', value: 'чай' },
        { field: 'category_id', operator: 'eq', value: ids.b },
        { field: 'status', operator: 'eq', value: 'published' },
        { field: 'is_hot', operator: 'eq', value: 'true' },
      ],
    });
    expect(result).toEqual({ data: [product], total: 41 });

    const [request] = requests;
    expect(request?.method).toBe('GET');
    expect(request?.path).toBe('/api/admin/v1/products');
    expect(request?.query).toEqual({
      _start: '20',
      _end: '40',
      _sort: 'created_at',
      _order: 'desc',
      q: 'чай',
      category_id: ids.b,
      status: 'published',
      is_hot: 'true',
    });
    const parsed = adminProductListQuerySchema.safeParse(request?.query);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ _start: 20, _end: 40, is_hot: true });
  });

  it('фильтры поставщиков и пользователей тоже проходят схемы контрактов', async () => {
    const { dp, requests } = provider(() => json(200, { items: [], total: 0 }));
    await dp.getList({
      resource: 'suppliers',
      pagination: { currentPage: 1, pageSize: 10 },
      sorters: [{ field: 'name', order: 'asc' }],
      filters: [
        { field: 'is_active', operator: 'eq', value: 'false' },
        { field: 'category_id', operator: 'eq', value: ids.c },
        { field: 'is_top', operator: 'eq', value: 'true' },
      ],
    });
    await dp.getList({
      resource: 'users',
      filters: [{ field: 'q', operator: 'eq', value: '123456789' }],
      sorters: [{ field: 'last_seen_at', order: 'desc' }],
    });
    expect(adminSupplierListQuerySchema.safeParse(requests[0]?.query).data).toMatchObject({
      is_active: false,
      is_top: true,
    });
    expect(adminUserListQuerySchema.safeParse(requests[1]?.query).success).toBe(true);
    expect(requests[1]?.path).toBe('/api/admin/v1/users');
  });

  it('pagination off — весь список страницами по 100 до total', async () => {
    const all = Array.from({ length: 230 }, (_, index) => ({ id: `id-${index}` }));
    const { dp, requests } = provider((request) => {
      const start = Number(request.query._start);
      const end = Number(request.query._end);
      return json(200, { items: all.slice(start, end), total: all.length });
    });
    const result = await dp.getList({
      resource: 'categories',
      pagination: { mode: 'off' },
      sorters: [{ field: 'sort_order', order: 'asc' }],
    });
    expect(result.total).toBe(230);
    expect(result.data).toHaveLength(230);
    expect(requests.map((request) => [request.query._start, request.query._end])).toEqual([
      ['0', '100'],
      ['100', '200'],
      ['200', '300'],
    ]);
    for (const request of requests) {
      expect(adminCategoryListQuerySchema.safeParse(request.query).success).toBe(true);
    }
    expect(ADMIN_PAGE_SIZE_MAX).toBe(100);
  });

  it('pagination off — пустая страница раньше total не зацикливает обход', async () => {
    const { dp, requests } = provider((request) =>
      json(200, {
        items: request.query._start === '0' ? [{ id: 'a' }, { id: 'b' }] : [],
        total: 150,
      }),
    );
    const result = await dp.getList({ resource: 'faq', pagination: { mode: 'off' } });
    expect(result.data).toHaveLength(2);
    expect(requests).toHaveLength(2);
  });

  it('неизвестный ресурс — ошибка разработки', async () => {
    const { dp } = provider(() => json(200, { items: [], total: 0 }));
    await expect(dp.getList({ resource: 'orders' })).rejects.toThrow(/неизвестный ресурс/);
  });
});

describe('запись', () => {
  it('getOne / create / update / deleteOne — пути и методы admin API', async () => {
    const { dp, requests } = provider((request) =>
      request.method === 'DELETE' ? json(200, { ok: true }) : json(200, { id: ids.a }),
    );
    await dp.getOne({ resource: 'suppliers', id: ids.a });
    const createBody = { parent_id: null, title: 'Чай', is_active: true };
    expect(adminCategoryCreateSchema.safeParse(createBody).success).toBe(true);
    await dp.create({ resource: 'categories', variables: createBody });
    const updateBody = { price_rub: 49_900, old_price_rub: 59_900, status: 'published' };
    expect(adminProductUpdateSchema.safeParse(updateBody).success).toBe(true);
    await dp.update({ resource: 'products', id: ids.b, variables: updateBody });
    const deleted = await dp.deleteOne({ resource: 'tiles', id: ids.c });

    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      `GET /api/admin/v1/suppliers/${ids.a}`,
      'POST /api/admin/v1/categories',
      `PATCH /api/admin/v1/products/${ids.b}`,
      `DELETE /api/admin/v1/tiles/${ids.c}`,
    ]);
    expect(requests[1]?.body).toEqual(createBody);
    expect(requests[2]?.body).toEqual(updateBody);
    // Refine ждёт запись удалённого — API отвечает { ok: true }, отдаём id.
    expect(deleted).toEqual({ data: { id: ids.c } });
  });

  it('настройки — одиночка: без id в пути', async () => {
    const { dp, requests } = provider(() => json(200, { stars_enabled: true }));
    await dp.getOne({ resource: 'settings', id: SINGLETON_ID });
    const body = { stars_enabled: false, kzt_markup_percent: 13 };
    expect(adminSettingsUpdateSchema.safeParse(body).success).toBe(true);
    await dp.update({ resource: 'settings', id: SINGLETON_ID, variables: body });
    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'GET /api/admin/v1/settings',
      'PATCH /api/admin/v1/settings',
    ]);
  });

  it('getMany — по одному запросу на уникальный id (выпадающие списки)', async () => {
    const { dp, requests } = provider((request) =>
      json(200, { id: request.path.split('/').pop(), name: 'x' }),
    );
    const result = await dp.getMany?.({ resource: 'suppliers', ids: [ids.a, ids.b, ids.a] });
    expect(result?.data.map((item) => item.id)).toEqual([ids.a, ids.b]);
    expect(requests).toHaveLength(2);
  });

  it('ошибка поля доходит до формы Refine как errors', async () => {
    const { dp } = provider(() =>
      apiError(400, 'bad_request', { old_price_rub: 'Старая цена должна быть больше цены' }),
    );
    const error = (await dp
      .update({ resource: 'products', id: ids.a, variables: { old_price_rub: 1 } })
      .catch((e: unknown) => e)) as AdminApiError;
    expect(error).toBeInstanceOf(AdminApiError);
    expect(error.statusCode).toBe(400);
    expect(error.errors).toEqual({ old_price_rub: 'Старая цена должна быть больше цены' });
  });
});

describe('custom', () => {
  it('порядок перетаскиванием: PUT с телом по схеме reorderBodySchema', async () => {
    const { dp, requests } = provider(() => json(200, { ok: true }));
    const body = { ids: [ids.b, ids.a] };
    expect(reorderBodySchema.safeParse(body).success).toBe(true);
    await dp.custom?.({ url: 'tiles/order', method: 'put', payload: body });
    expect(requests[0]).toMatchObject({
      method: 'PUT',
      path: '/api/admin/v1/tiles/order',
      body,
    });
  });

  it('DELETE без тела; head/options не поддерживаются', async () => {
    const { dp, requests } = provider(() => json(200, { ok: true }));
    await dp.custom?.({ url: `categories/${ids.a}/image`, method: 'delete', payload: { x: 1 } });
    expect(requests[0]?.body).toBeUndefined();
    await expect(dp.custom?.({ url: 'faq', method: 'head' })).rejects.toThrow(/head/);
  });

  it('getApiUrl — префикс admin API', () => {
    const { dp } = provider(() => json(200, {}));
    expect(dp.getApiUrl()).toBe('/api/admin/v1');
  });
});
