import { z } from 'zod';
import { idParamsSchema, isoDateTimeSchema, okResponseSchema, uuidSchema } from '../common.ts';
import { photoSchema } from '../images.ts';
import { defineRoute } from '../route.ts';
import { contactTypeSchema } from '../suppliers.ts';
import {
  adminErrorResponses,
  adminListQuerySchema,
  adminListResponseSchema,
  adminSearchSchema,
  attachUploadBodySchema,
  CATALOG_ROLES,
  contactWarningSchema,
  imageProcessingResponseSchema,
  queryBooleanSchema,
  reorderBodySchema,
} from './common.ts';

// Поставщики в админке (§11): имя, описание, аватар, категории (мультивыбор корневых), порядок,
// контакты разных типов, флаг «ТОП недели» [9453]. Категории и контакты — часть записи
// поставщика: форма отправляет их целиком, сервер заменяет набор (контакты — в порядке массива).

export const adminSupplierContactSchema = z.object({
  id: uuidSchema,
  type: contactTypeSchema,
  /** Нормализованная ссылка (`validateContact` из @tema/domain). */
  value: z.string(),
  sort_order: z.int(),
});

/** Контакт в форме: значение нормализует сервер; неверное — 400 с `fields['contacts.N.value']`. */
export const adminSupplierContactInputSchema = z.object({
  type: contactTypeSchema,
  value: z.string().trim().min(1).max(2048),
});

export const adminSupplierSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  /** Пресет `supplier-hero` (портрет, ширина по пропорциям); `null` — иконка магазина. */
  avatar: photoSchema.nullable(),
  /** Загрузка аватара ждёт обработки (`avatar_upload_key`): индикатор «Обрабатывается». */
  avatar_pending: z.boolean(),
  sort_order: z.int(),
  is_active: z.boolean(),
  /**
   * «ТОП поставщики недели» на главной [9453]: ручной флаг, как Hot у товара (этап 6.5). В блоке —
   * первые три видимых с флагом в порядке списка.
   */
  is_top: z.boolean(),
  source: z.enum(['manual', 'import']),
  external_ref: z.string().nullable(),
  /** Корневые категории [9315]. */
  category_ids: z.array(uuidSchema),
  contacts: z.array(adminSupplierContactSchema),
  /** Товаров всего (любой статус): поставщика с товарами удалить нельзя — только выключить. */
  product_count: z.int().nonnegative(),
  /**
   * Контакты в имени (`@username`, `t.me/`, телефон): имя видно без доступа, поэтому это
   * предупреждение модератору; запись не блокируется (как у товара, §6.2 п. 4).
   */
  contact_warnings: z.array(contactWarningSchema),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type AdminSupplier = z.infer<typeof adminSupplierSchema>;

const supplierWritableFields = {
  /** Как есть, с emoji [9314]; сервер приводит к NFC (`normalizeCatalogName`). */
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable(),
  sort_order: z.int().min(-1_000_000).max(1_000_000),
  is_active: z.boolean(),
  is_top: z.boolean(),
  category_ids: z.array(uuidSchema).max(100),
  contacts: z.array(adminSupplierContactInputSchema).max(20),
};

export const adminSupplierCreateSchema = z.object({
  ...supplierWritableFields,
  description: supplierWritableFields.description.default(null),
  sort_order: supplierWritableFields.sort_order.optional(),
  is_active: supplierWritableFields.is_active.default(true),
  is_top: supplierWritableFields.is_top.default(false),
  category_ids: supplierWritableFields.category_ids.default([]),
  contacts: supplierWritableFields.contacts.default([]),
});

export const adminSupplierUpdateSchema = z.object(supplierWritableFields).partial();

export const adminSupplierListQuerySchema = adminListQuerySchema(
  ['sort_order', 'name', 'created_at', 'updated_at'],
  'sort_order',
  {
    /** По имени (ILIKE). */
    q: adminSearchSchema,
    category_id: uuidSchema.optional(),
    is_active: queryBooleanSchema.optional(),
    is_top: queryBooleanSchema.optional(),
  },
);

const R = { auth: 'admin', adminRoles: CATALOG_ROLES, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminSupplierListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/suppliers',
  schema: {
    querystring: adminSupplierListQuerySchema,
    response: { 200: adminListResponseSchema(adminSupplierSchema), ...E },
  },
});
export const adminSupplierGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/suppliers/:id',
  schema: { params: idParamsSchema, response: { 200: adminSupplierSchema, ...E } },
});
export const adminSupplierCreateRoute = defineRoute({
  ...R,
  method: 'POST',
  path: '/api/admin/v1/suppliers',
  schema: { body: adminSupplierCreateSchema, response: { 200: adminSupplierSchema, ...E } },
});
export const adminSupplierUpdateRoute = defineRoute({
  ...R,
  method: 'PATCH',
  path: '/api/admin/v1/suppliers/:id',
  schema: {
    params: idParamsSchema,
    body: adminSupplierUpdateSchema,
    response: { 200: adminSupplierSchema, ...E },
  },
});
/** 409 — у поставщика есть товары. */
export const adminSupplierDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/suppliers/:id',
  schema: { params: idParamsSchema, response: { 200: okResponseSchema, ...E } },
});
export const adminSupplierReorderRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/suppliers/order',
  schema: { body: reorderBodySchema, response: { 200: okResponseSchema, ...E } },
});
/** Аватар: загрузка → `images.process` (пресеты `supplier-*`) → `avatar_*`. Ответ 202. */
export const adminSupplierAvatarRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/suppliers/:id/avatar',
  schema: {
    params: idParamsSchema,
    body: attachUploadBodySchema,
    response: { 202: imageProcessingResponseSchema, ...E },
  },
});
export const adminSupplierAvatarDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/suppliers/:id/avatar',
  schema: { params: idParamsSchema, response: { 200: adminSupplierSchema, ...E } },
});
