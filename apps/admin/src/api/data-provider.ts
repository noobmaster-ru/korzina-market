import type {
  BaseRecord,
  CreateParams,
  CreateResponse,
  CrudFilter,
  CrudSort,
  CustomParams,
  CustomResponse,
  DataProvider,
  DeleteOneParams,
  DeleteOneResponse,
  GetListParams,
  GetListResponse,
  GetManyParams,
  GetManyResponse,
  GetOneParams,
  GetOneResponse,
  Pagination,
  UpdateParams,
  UpdateResponse,
} from '@refinedev/core';
import { ADMIN_API_BASE, type AdminHttp, type QueryValue } from './http.ts';
import { resourcePath } from './resources.ts';

// dataProvider Refine под admin API (@tema/contracts admin/common.ts):
//   getList   → GET    /<ресурс>?_start&_end&_sort&_order&<фильтры> → { items, total }
//   getOne    → GET    /<ресурс>/:id           create → POST  /<ресурс>
//   update    → PATCH  /<ресурс>/:id           deleteOne → DELETE /<ресурс>/:id → { ok: true }
//   custom    → любой путь admin API (порядок, картинки, загрузки)
// Ресурс-одиночка (settings) — без id в пути.

/** Наибольшая страница admin API (`ADMIN_PAGE_SIZE_MAX` в @tema/contracts). */
export const ADMIN_PAGE_SIZE_MAX = 100;
/** Страница Refine по умолчанию (`Pagination.pageSize`). */
const DEFAULT_PAGE_SIZE = 10;

interface AdminListResponse<T> {
  items: T[];
  total: number;
}

/** `_sort`/`_order`: admin API сортирует по одному полю — берём первое. */
export function sortQuery(sorters: readonly CrudSort[] | undefined): Record<string, QueryValue> {
  const first = sorters?.[0];
  return first ? { _sort: first.field, _order: first.order } : {};
}

function isEmptyFilterValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * Фильтры → параметры запроса. Admin API понимает только равенство по полю (`q` — поиск,
 * `category_id`, `status`, `is_hot`…), поэтому поддержаны операторы `eq` и `contains`
 * (для поля поиска). Остальные — ошибка разработки, а не молчаливо пропущенный фильтр.
 */
export function filterQuery(
  filters: readonly CrudFilter[] | undefined,
): Record<string, QueryValue> {
  const query: Record<string, QueryValue> = {};
  for (const filter of filters ?? []) {
    if (!('field' in filter)) {
      throw new Error(`admin API: составные фильтры (${filter.operator}) не поддерживаются`);
    }
    if (filter.operator !== 'eq' && filter.operator !== 'contains') {
      throw new Error(`admin API: фильтр ${filter.field} ${filter.operator} не поддерживается`);
    }
    if (isEmptyFilterValue(filter.value)) {
      continue;
    }
    if (Array.isArray(filter.value)) {
      throw new Error(`admin API: фильтр ${filter.field} — одно значение, не список`);
    }
    query[filter.field] = filter.value as QueryValue;
  }
  return query;
}

/** Окно страницы Refine → `_start`/`_end` (с 0, `_end` не включая). */
export function pageQuery(pagination: Pagination | undefined): { _start: number; _end: number } {
  const currentPage = Math.max(1, pagination?.currentPage ?? 1);
  const pageSize = Math.min(
    ADMIN_PAGE_SIZE_MAX,
    Math.max(1, pagination?.pageSize ?? DEFAULT_PAGE_SIZE),
  );
  const start = (currentPage - 1) * pageSize;
  return { _start: start, _end: start + pageSize };
}

export function createDataProvider(http: AdminHttp): DataProvider {
  async function fetchPage<T>(
    path: string,
    query: Record<string, QueryValue>,
    window: { _start: number; _end: number },
  ): Promise<AdminListResponse<T>> {
    return http.request<AdminListResponse<T>>(path, { query: { ...query, ...window } });
  }

  /**
   * Весь список страницами по `ADMIN_PAGE_SIZE_MAX` — для `pagination.mode: 'off' | 'client'`
   * (дерево категорий, плитки, FAQ, порядок поставщиков). Останавливается на `total` или на
   * пустой странице (записи удалили во время обхода).
   */
  async function fetchAll<T>(
    path: string,
    query: Record<string, QueryValue>,
  ): Promise<GetListResponse<T>> {
    const data: T[] = [];
    let total = 0;
    for (let start = 0; ; start += ADMIN_PAGE_SIZE_MAX) {
      const page = await fetchPage<T>(path, query, {
        _start: start,
        _end: start + ADMIN_PAGE_SIZE_MAX,
      });
      data.push(...page.items);
      total = page.total;
      if (page.items.length === 0 || data.length >= total) {
        break;
      }
    }
    return { data, total: Math.max(total, data.length) };
  }

  const provider: DataProvider = {
    getApiUrl: () => ADMIN_API_BASE,

    async getList<TData extends BaseRecord>({
      resource,
      pagination,
      sorters,
      filters,
    }: GetListParams): Promise<GetListResponse<TData>> {
      const path = resourcePath(resource);
      const query = { ...sortQuery(sorters), ...filterQuery(filters) };
      const mode = pagination?.mode ?? 'server';
      if (mode !== 'server') {
        return fetchAll<TData>(path, query);
      }
      const page = await fetchPage<TData>(path, query, pageQuery(pagination));
      return { data: page.items, total: page.total };
    },

    async getMany<TData extends BaseRecord>({
      resource,
      ids,
    }: GetManyParams): Promise<GetManyResponse<TData>> {
      // Отдельного запроса «по списку id» в admin API нет; нужен выпадающим спискам для
      // уже выбранных значений (обычно одно-два).
      const unique = [...new Set(ids.map(String))];
      const data = await Promise.all(
        unique.map((id) => http.request<TData>(resourcePath(resource, id))),
      );
      return { data };
    },

    async getOne<TData extends BaseRecord>({
      resource,
      id,
    }: GetOneParams): Promise<GetOneResponse<TData>> {
      const data = await http.request<TData>(resourcePath(resource, id));
      return { data };
    },

    async create<TData extends BaseRecord, TVariables>({
      resource,
      variables,
    }: CreateParams<TVariables>): Promise<CreateResponse<TData>> {
      const data = await http.request<TData>(resourcePath(resource), {
        method: 'POST',
        body: variables,
      });
      return { data };
    },

    async update<TData extends BaseRecord, TVariables>({
      resource,
      id,
      variables,
    }: UpdateParams<TVariables>): Promise<UpdateResponse<TData>> {
      const data = await http.request<TData>(resourcePath(resource, id), {
        method: 'PATCH',
        body: variables,
      });
      return { data };
    },

    async deleteOne<TData extends BaseRecord, TVariables>({
      resource,
      id,
    }: DeleteOneParams<TVariables>): Promise<DeleteOneResponse<TData>> {
      await http.request(resourcePath(resource, id), { method: 'DELETE' });
      // Ответ admin API — `{ ok: true }`; Refine ждёт запись — отдаём её id.
      return { data: { id } as TData };
    },

    async custom<TData extends BaseRecord, TQuery, TPayload>({
      url,
      method,
      payload,
      query,
      sorters,
      filters,
    }: CustomParams<TQuery, TPayload>): Promise<CustomResponse<TData>> {
      if (method === 'head' || method === 'options') {
        throw new Error(`admin API: метод ${method} не поддерживается`);
      }
      const upper = method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      const data = await http.request<TData>(url, {
        method: upper,
        query: {
          ...(query as Record<string, QueryValue> | undefined),
          ...sortQuery(sorters),
          ...filterQuery(filters),
        },
        body: upper === 'GET' || upper === 'DELETE' ? undefined : (payload ?? {}),
      });
      return { data };
    },
  };
  return provider;
}
