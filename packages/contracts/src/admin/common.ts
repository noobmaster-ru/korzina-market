import { z } from 'zod';
import { errorResponseSchema } from '../errors.ts';
import type { AdminRoleName } from '../route.ts';

// Общие части admin API (§11, `/api/admin/v1/*`). Формат рассчитан на свой data provider
// Refine (@refinedev/core 5):
// - getList  → GET  /<resource>?_start&_end&_sort&_order&<фильтры>  → { items, total }
// - getOne   → GET  /<resource>/:id                                 → запись
// - create   → POST /<resource>                                     → запись
// - update   → PATCH /<resource>/:id (частично)                     → запись
// - deleteOne→ DELETE /<resource>/:id                               → { ok: true }
// Нестандартные действия (порядок, картинки, загрузки) — отдельные маршруты, provider.custom.
// Деньги — копейки, как в Mini App API и в БД (§9); форма админки переводит из рублей.

/** Роли, которым доступен каталог и FAQ. [уточнить] Матрицы ролей в §11 нет. */
export const CATALOG_ROLES: readonly AdminRoleName[] = ['admin', 'moderator'];
/** Только admin: настройки, тариф, пользователи, журнал. [уточнить] */
export const ADMIN_ONLY: readonly AdminRoleName[] = ['admin'];

/** Наибольшая страница списка админки. */
export const ADMIN_PAGE_SIZE_MAX = 100;
/** Страница по умолчанию, если `_end` не передан. */
export const ADMIN_PAGE_SIZE_DEFAULT = 25;

/** Ошибки маршрутов админки: схема (400), нет сессии (401), роль (403), нет записи (404), целостность (409). */
export const adminErrorResponses = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
  429: errorResponseSchema,
  500: errorResponseSchema,
} as const;

/** `?flag=true|false` → boolean. Только для querystring. */
export const queryBooleanSchema = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.boolean(),
);

/** `?q=` — пустая строка как отсутствие. Только для querystring. */
export const adminSearchSchema = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().trim().min(1).max(200).optional(),
);

/**
 * Параметры списка в стиле json-server/simple-rest: `_start` (с 0), `_end` (не включая;
 * нет — `_start + 25`), `_sort` из разрешённых полей, `_order`; плюс фильтры ресурса.
 */
export function adminListQuerySchema<
  const Sort extends readonly [string, ...string[]],
  const Filters extends z.ZodRawShape,
>(sortFields: Sort, defaultSort: Sort[number], filters: Filters) {
  return z
    .object({
      _start: z.coerce.number().int().min(0).default(0),
      _end: z.coerce.number().int().min(1).optional(),
      _sort: z.enum(sortFields).default(defaultSort),
      _order: z.enum(['asc', 'desc']).default('asc'),
      ...filters,
    })
    .refine(
      (query) => {
        // С обобщёнными фильтрами TS не выводит поля выхода — берём только окно страницы.
        const { _start, _end } = query as unknown as { _start: number; _end?: number };
        return _end === undefined || (_end > _start && _end - _start <= ADMIN_PAGE_SIZE_MAX);
      },
      {
        message: `_end должен быть больше _start не более чем на ${ADMIN_PAGE_SIZE_MAX}`,
        path: ['_end'],
      },
    );
}

/** Окно страницы из `_start`/`_end`: `offset`/`limit` для SQL. */
export function adminPageWindow(query: { readonly _start: number; readonly _end?: number }): {
  offset: number;
  limit: number;
} {
  return {
    offset: query._start,
    limit: (query._end ?? query._start + ADMIN_PAGE_SIZE_DEFAULT) - query._start,
  };
}

/** Ответ списка: записи страницы и общее число под фильтром (для пагинации Refine). */
export function adminListResponseSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item).max(ADMIN_PAGE_SIZE_MAX),
    total: z.int().nonnegative(),
  });
}

/**
 * Новый порядок перетаскиванием (dnd-kit, §11): id в нужном порядке, `sort_order` станет
 * индексом. Для вложенных наборов (подкатегории одного родителя, фото товара) — только id
 * этого набора, и все они обязаны в нём быть.
 */
export const reorderBodySchema = z.object({
  ids: z.array(z.uuid()).min(1).max(1000),
});

/** Привязка загруженного в S3 файла (ключ из `/uploads/sign`, префикс `uploads/`). */
export const uploadKeySchema = z
  .string()
  .regex(/^uploads\/[A-Za-z0-9._/-]{1,200}$/)
  .refine((key) => !key.includes('..'), { message: 'ключ без «..»' });

export const attachUploadBodySchema = z.object({ upload_key: uploadKeySchema });

/**
 * Картинка поставлена в `images.process` (§10): аватар поставщика, картинка категории или
 * плитки появятся после обработки (перечитать запись).
 */
export const imageProcessingResponseSchema = z.object({ status: z.literal('processing') });

/**
 * Предупреждение модератору: контакт в тексте товара (§6.2 п. 4, `findContactsInText`) или в
 * имени поставщика (`name`: видно без доступа, ревью безопасности этапа 1 [уточнить у заказчика]).
 */
export const contactWarningSchema = z.object({
  field: z.enum(['title', 'description', 'name']),
  kind: z.enum(['username', 'telegram_link', 'tg_link', 'phone']),
  match: z.string(),
});
export type ContactWarning = z.infer<typeof contactWarningSchema>;
