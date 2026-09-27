import { z } from 'zod';
import { faqAnswerBlockSchema } from '../catalog.ts';
import { idParamsSchema, isoDateTimeSchema, okResponseSchema, uuidSchema } from '../common.ts';
import { imageSourcesSchema } from '../images.ts';
import { defineRoute } from '../route.ts';
import {
  adminErrorResponses,
  adminListQuerySchema,
  adminListResponseSchema,
  adminSearchSchema,
  attachUploadBodySchema,
  CATALOG_ROLES,
  imageProcessingResponseSchema,
  queryBooleanSchema,
  reorderBodySchema,
} from './common.ts';

// Категории, плитки и FAQ приложения в админке (§11). Любая запись пишется в `audit_log`;
// `app_settings.catalog_version` (§6.4) при этом поднимает триггер БД.

const titleSchema = z.string().trim().min(1).max(200);
const sortOrderSchema = z.int().min(-1_000_000).max(1_000_000);

// ─── Категории: дерево в 2 уровня, порядок перетаскиванием ─────────────────

export const adminCategorySchema = z.object({
  id: uuidSchema,
  /** `null` — корневая (плитка, чип фильтра поставщиков); иначе подкатегория. */
  parent_id: uuidSchema.nullable(),
  title: z.string(),
  /** Пресет `thumb` (§5.4); `null` — плейсхолдер [9299]. */
  image: imageSourcesSchema.nullable(),
  /** Загрузка картинки ждёт обработки (`image_upload_key`): индикатор «Обрабатывается». */
  image_pending: z.boolean(),
  sort_order: z.int(),
  is_active: z.boolean(),
  /** Товаров в подкатегории (для корневой — во всех её подкатегориях): удалить можно только пустую. */
  product_count: z.int().nonnegative(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminCategory = z.infer<typeof adminCategorySchema>;

export const adminCategoryCreateSchema = z.object({
  parent_id: uuidSchema.nullable().default(null),
  title: titleSchema,
  sort_order: sortOrderSchema.optional(),
  is_active: z.boolean().default(true),
});

export const adminCategoryUpdateSchema = z
  .object({
    parent_id: uuidSchema.nullable(),
    title: titleSchema,
    sort_order: sortOrderSchema,
    is_active: z.boolean(),
  })
  .partial();

export const adminCategoryListQuerySchema = adminListQuerySchema(
  ['sort_order', 'title', 'created_at', 'updated_at'],
  'sort_order',
  {
    q: adminSearchSchema,
    /** Родитель: uuid или `root` — только корневые. Без фильтра — все. */
    parent_id: z.union([uuidSchema, z.literal('root')]).optional(),
    is_active: queryBooleanSchema.optional(),
  },
);

/** Порядок внутри одного родителя (`parent_id: null` — корневые). */
export const adminCategoryReorderSchema = reorderBodySchema.extend({
  parent_id: uuidSchema.nullable(),
});

// ─── Плитки: один набор на главную и каталог ───────────────────────────────

const tileTargetTypeSchema = z.enum(['category', 'promo', 'suppliers']);

export const adminTileSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  /** Пресет `tile`; `null` — плейсхолдер до бренд-ассетов (§19 п. 25). */
  image: imageSourcesSchema.nullable(),
  /** Загрузка картинки ждёт обработки (`image_upload_key`). */
  image_pending: z.boolean(),
  target_type: tileTargetTypeSchema,
  /** Только для `category`. */
  target_id: uuidSchema.nullable(),
  sort_order: z.int(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminTile = z.infer<typeof adminTileSchema>;

const tileTargetCheck = (tile: { target_type?: string; target_id?: string | null }) =>
  tile.target_type === undefined || (tile.target_type === 'category') === (tile.target_id != null);
const tileTargetMessage = {
  message: 'target_id задаётся только для target_type = category',
  path: ['target_id'],
};

export const adminTileCreateSchema = z
  .object({
    title: titleSchema,
    target_type: tileTargetTypeSchema,
    target_id: uuidSchema.nullable().default(null),
    sort_order: sortOrderSchema.optional(),
  })
  .refine(tileTargetCheck, tileTargetMessage);

/** Цель меняется парой `target_type` + `target_id`. */
export const adminTileUpdateSchema = z
  .object({
    title: titleSchema,
    target_type: tileTargetTypeSchema,
    target_id: uuidSchema.nullable(),
    sort_order: sortOrderSchema,
  })
  .partial()
  .refine(tileTargetCheck, tileTargetMessage);

export const adminTileListQuerySchema = adminListQuerySchema(
  ['sort_order', 'title'],
  'sort_order',
  {},
);

// ─── FAQ приложения [9306–9313] ────────────────────────────────────────────

export const adminFaqItemSchema = z.object({
  id: uuidSchema,
  question: z.string(),
  answer_blocks: z.array(faqAnswerBlockSchema),
  sort_order: z.int(),
  is_active: z.boolean(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminFaqItem = z.infer<typeof adminFaqItemSchema>;

export const adminFaqItemCreateSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answer_blocks: z.array(faqAnswerBlockSchema).min(1).max(50),
  sort_order: sortOrderSchema.optional(),
  is_active: z.boolean().default(true),
});

export const adminFaqItemUpdateSchema = adminFaqItemCreateSchema
  .extend({ sort_order: sortOrderSchema, is_active: z.boolean() })
  .partial();

export const adminFaqListQuerySchema = adminListQuerySchema(['sort_order'], 'sort_order', {
  is_active: queryBooleanSchema.optional(),
});

// ─── Маршруты ──────────────────────────────────────────────────────────────

const R = { auth: 'admin', adminRoles: CATALOG_ROLES, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminCategoryListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/categories',
  schema: {
    querystring: adminCategoryListQuerySchema,
    response: { 200: adminListResponseSchema(adminCategorySchema), ...E },
  },
});
export const adminCategoryGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/categories/:id',
  schema: { params: idParamsSchema, response: { 200: adminCategorySchema, ...E } },
});
export const adminCategoryCreateRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/categories',
  schema: { body: adminCategoryCreateSchema, response: { 200: adminCategorySchema, ...E } },
});
export const adminCategoryUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/categories/:id',
  schema: {
    params: idParamsSchema,
    body: adminCategoryUpdateSchema,
    response: { 200: adminCategorySchema, ...E },
  },
});
/** 409 — есть товары, подкатегории или плитка на категорию. */
export const adminCategoryDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/categories/:id',
  schema: { params: idParamsSchema, response: { 200: okResponseSchema, ...E } },
});
export const adminCategoryReorderRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/categories/order',
  schema: { body: adminCategoryReorderSchema, response: { 200: okResponseSchema, ...E } },
});
/** Картинка подкатегории: загрузка → `images.process` → `image_key`. Ответ 202. */
export const adminCategoryImageRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/categories/:id/image',
  schema: {
    params: idParamsSchema,
    body: attachUploadBodySchema,
    response: { 202: imageProcessingResponseSchema, ...E },
  },
});
export const adminCategoryImageDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/categories/:id/image',
  schema: { params: idParamsSchema, response: { 200: adminCategorySchema, ...E } },
});

export const adminTileListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/tiles',
  schema: {
    querystring: adminTileListQuerySchema,
    response: { 200: adminListResponseSchema(adminTileSchema), ...E },
  },
});
export const adminTileGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/tiles/:id',
  schema: { params: idParamsSchema, response: { 200: adminTileSchema, ...E } },
});
export const adminTileCreateRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/tiles',
  schema: { body: adminTileCreateSchema, response: { 200: adminTileSchema, ...E } },
});
export const adminTileUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/tiles/:id',
  schema: {
    params: idParamsSchema,
    body: adminTileUpdateSchema,
    response: { 200: adminTileSchema, ...E },
  },
});
export const adminTileDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/tiles/:id',
  schema: { params: idParamsSchema, response: { 200: okResponseSchema, ...E } },
});
export const adminTileReorderRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/tiles/order',
  schema: { body: reorderBodySchema, response: { 200: okResponseSchema, ...E } },
});
export const adminTileImageRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/tiles/:id/image',
  schema: {
    params: idParamsSchema,
    body: attachUploadBodySchema,
    response: { 202: imageProcessingResponseSchema, ...E },
  },
});
export const adminTileImageDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/tiles/:id/image',
  schema: { params: idParamsSchema, response: { 200: adminTileSchema, ...E } },
});

export const adminFaqListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/faq',
  schema: {
    querystring: adminFaqListQuerySchema,
    response: { 200: adminListResponseSchema(adminFaqItemSchema), ...E },
  },
});
export const adminFaqGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/faq/:id',
  schema: { params: idParamsSchema, response: { 200: adminFaqItemSchema, ...E } },
});
export const adminFaqCreateRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/faq',
  schema: { body: adminFaqItemCreateSchema, response: { 200: adminFaqItemSchema, ...E } },
});
export const adminFaqUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/faq/:id',
  schema: {
    params: idParamsSchema,
    body: adminFaqItemUpdateSchema,
    response: { 200: adminFaqItemSchema, ...E },
  },
});
export const adminFaqDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/faq/:id',
  schema: { params: idParamsSchema, response: { 200: okResponseSchema, ...E } },
});
export const adminFaqReorderRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/faq/order',
  schema: { body: reorderBodySchema, response: { 200: okResponseSchema, ...E } },
});
