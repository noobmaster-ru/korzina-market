import { z } from 'zod';
import {
  idParamsSchema,
  isoDateTimeSchema,
  kopecksSchema,
  okResponseSchema,
  uuidSchema,
} from '../common.ts';
import { imageSourcesSchema } from '../images.ts';
import { defineRoute } from '../route.ts';
import {
  adminErrorResponses,
  adminListQuerySchema,
  adminListResponseSchema,
  adminSearchSchema,
  attachUploadBodySchema,
  CATALOG_ROLES,
  contactWarningSchema,
  queryBooleanSchema,
  reorderBodySchema,
} from './common.ts';

// Товары в админке (§11): статусы draft/published/archived, флаг Hot, цена и старая цена,
// фото через Uppy (presigned multipart в S3), порядок фото перетаскиванием. Запись идёт через
// CatalogWriter (§9): валидация, поиск, версия кэша, проверка контактов в тексте.

export const productStatusSchema = z.enum(['draft', 'published', 'archived']);

export const adminProductImageSchema = z.object({
  id: uuidSchema,
  /** pending — ждёт `images.process`; failed — см. `error`. */
  status: z.enum(['pending', 'ready', 'failed']),
  error: z.string().nullable(),
  sort_order: z.int(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  /** Превью (пресет `card`) — только для `ready`. */
  preview: imageSourcesSchema.nullable(),
});
export type AdminProductImage = z.infer<typeof adminProductImageSchema>;

export const adminProductSchema = z.object({
  id: uuidSchema,
  supplier: z.object({ id: uuidSchema, name: z.string() }),
  /** Подкатегория и её корневая — для фильтров и хлебных крошек. */
  category: z.object({ id: uuidSchema, title: z.string(), parent_id: uuidSchema.nullable() }),
  title: z.string(),
  description: z.string().nullable(),
  /** Копейки. */
  price_rub: kopecksSchema,
  old_price_rub: kopecksSchema.nullable(),
  discount_percent: z.int().min(0).max(100).nullable(),
  is_hot: z.boolean(),
  status: productStatusSchema,
  source: z.enum(['manual', 'import']),
  external_ref: z.string().nullable(),
  published_at: isoDateTimeSchema.nullable(),
  images: z.array(adminProductImageSchema),
  /**
   * `@username`, `t.me/`, `tg://`, телефоны в названии и описании (§6.2 п. 4): модератор видит
   * предупреждение, но сохранение не блокируется.
   */
  contact_warnings: z.array(contactWarningSchema),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminProduct = z.infer<typeof adminProductSchema>;

const productWritableFields = {
  supplier_id: uuidSchema,
  /** Подкатегория: корневая — 400 (товары только в подкатегориях, §9). */
  category_id: uuidSchema,
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(10_000).nullable(),
  price_rub: kopecksSchema,
  /** Строго больше цены (CHECK в БД), иначе 400 с `fields.old_price_rub`. */
  old_price_rub: kopecksSchema.nullable(),
  is_hot: z.boolean(),
  status: productStatusSchema,
};

const oldPriceCheck = (product: { price_rub?: number; old_price_rub?: number | null }) =>
  product.old_price_rub == null ||
  product.price_rub === undefined ||
  product.old_price_rub > product.price_rub;
const oldPriceMessage = { message: 'старая цена должна быть больше цены', path: ['old_price_rub'] };

export const adminProductCreateSchema = z
  .object({
    ...productWritableFields,
    description: productWritableFields.description.default(null),
    old_price_rub: productWritableFields.old_price_rub.default(null),
    is_hot: productWritableFields.is_hot.default(false),
    status: productWritableFields.status.default('draft'),
  })
  .refine(oldPriceCheck, oldPriceMessage);

/** Частичное обновление; пара цен, если приходит вместе, проверяется сразу, иначе — CHECK БД. */
export const adminProductUpdateSchema = z
  .object(productWritableFields)
  .partial()
  .refine(oldPriceCheck, oldPriceMessage);

export const adminProductListQuerySchema = adminListQuerySchema(
  ['created_at', 'updated_at', 'published_at', 'price_rub', 'title'],
  'created_at',
  {
    /** По названию (FTS/ILIKE — на выбор admin API). */
    q: adminSearchSchema,
    supplier_id: uuidSchema.optional(),
    /** Подкатегория или корневая (тогда — все её подкатегории). */
    category_id: uuidSchema.optional(),
    status: productStatusSchema.optional(),
    is_hot: queryBooleanSchema.optional(),
    /** Есть старая цена — товар в «Акциях» (§19 п. 31). */
    has_old_price: queryBooleanSchema.optional(),
  },
);

const R = { auth: 'admin', adminRoles: CATALOG_ROLES, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminProductListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/products',
  schema: {
    querystring: adminProductListQuerySchema,
    response: { 200: adminListResponseSchema(adminProductSchema), ...E },
  },
});
export const adminProductGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/products/:id',
  schema: { params: idParamsSchema, response: { 200: adminProductSchema, ...E } },
});
export const adminProductCreateRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/products',
  schema: { body: adminProductCreateSchema, response: { 200: adminProductSchema, ...E } },
});
export const adminProductUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/products/:id',
  schema: {
    params: idParamsSchema,
    body: adminProductUpdateSchema,
    response: { 200: adminProductSchema, ...E },
  },
});
export const adminProductDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/products/:id',
  schema: { params: idParamsSchema, response: { 200: okResponseSchema, ...E } },
});

/**
 * Привязать загруженное фото: строка `product_images` в статусе `pending` + задача
 * `images.process {target: 'product_image', image_id}`. Ответ 202 с этой строкой.
 */
export const adminProductImageAddRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/products/:id/images',
  schema: {
    params: idParamsSchema,
    body: attachUploadBodySchema,
    response: { 202: adminProductImageSchema, ...E },
  },
});

export const productImageParamsSchema = z.object({ id: uuidSchema, imageId: uuidSchema });

export const adminProductImageDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/products/:id/images/:imageId',
  schema: { params: productImageParamsSchema, response: { 200: okResponseSchema, ...E } },
});

/** Порядок фото: все id фото товара, первое — обложка карточки. */
export const adminProductImageReorderRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/products/:id/images/order',
  schema: {
    params: idParamsSchema,
    body: reorderBodySchema,
    response: { 200: okResponseSchema, ...E },
  },
});
