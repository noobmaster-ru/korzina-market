import { z } from 'zod';
import { productPageSchema } from './catalog.ts';
import { idParamsSchema, uuidSchema } from './common.ts';
import { errorResponseSchema, sessionErrorResponses } from './errors.ts';
import { photoSchema } from './images.ts';
import { pageQuerySchema, pageSchema } from './pagination.ts';
import { paymentRequiredResponseSchema } from './paywall.ts';
import { defineRoute } from './route.ts';

// Поставщики [9314–9317], их контакты [9303] и «ТОП поставщики недели» на главной [9453]. Без
// доступа не отдаются никогда: список, ТОП и страница поставщика, ассортимент и контакты — 402
// с данными шторки оплаты (§6.2, правила paywall 1, 5; §19 п. 17). Имя поставщика видно только
// в карточке товара.

/**
 * Тип контакта (§19 п. 37): `CONTACT_TYPES` в @tema/db и `ContactType` в @tema/domain.
 * telegram → `openTelegramLink`, остальные → `openLink` (§5.2).
 */
export const contactTypeSchema = z.enum(['telegram', 'website', 'vk', 'whatsapp', 'max', 'other']);
export type ContactTypeName = z.infer<typeof contactTypeSchema>;

/** Контакт в шторке [9303]: тип и нормализованная ссылка (`validateContact` из @tema/domain). */
export const contactSchema = z.object({ type: contactTypeSchema, value: z.string() });
export type ContactDto = z.infer<typeof contactSchema>;

export const supplierContactsResponseSchema = z.object({ contacts: z.array(contactSchema) });
export type SupplierContactsResponse = z.infer<typeof supplierContactsResponseSchema>;

/**
 * Поставщик в списке [9314] (аватар — пресет `supplier-thumb`, квадрат) и шапка страницы
 * [9317] (`supplier-hero`: высота 68, ширина по `width/height`). `avatar: null` — иконка
 * магазина [9316].
 */
export const supplierSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  avatar: photoSchema.nullable(),
});
export type SupplierDto = z.infer<typeof supplierSchema>;

export const supplierPageSchema = pageSchema(supplierSchema);
export type SupplierPage = z.infer<typeof supplierPageSchema>;

/** Сколько поставщиков в блоке «ТОП поставщики недели» на главной [9453] (решение 30.09.2026). */
export const TOP_SUPPLIERS_LIMIT = 3;

/** Блок «ТОП поставщики недели» [9453]: без курсора, шеврон ведёт на список [9314]. */
export const topSuppliersResponseSchema = z.object({
  items: z.array(supplierSchema).max(TOP_SUPPLIERS_LIMIT),
});
export type TopSuppliersResponse = z.infer<typeof topSuppliersResponseSchema>;

/** Сколько категорий можно выбрать в фильтре — с запасом над числом корневых [9315]. */
export const SUPPLIER_FILTER_MAX_CATEGORIES = 50;

/**
 * `?categories=<id,…>`: корневые категории через запятую (или повтором параметра). Логика
 * ИЛИ (§19 п. 34). Пусто — все поставщики. Порядок: `sort_order`, имя
 * (§19 п. 36).
 */
export const supplierCategoriesQuerySchema = z.preprocess((value) => {
  if (value === undefined || value === '') return [];
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((item) =>
    typeof item === 'string' ? item.split(',').filter((part) => part !== '') : [item],
  );
}, z.array(uuidSchema).max(SUPPLIER_FILTER_MAX_CATEGORIES));

export const supplierListQuerySchema = pageQuerySchema.extend({
  categories: supplierCategoriesQuerySchema,
});

const paidResponses = {
  ...sessionErrorResponses,
  402: paymentRequiredResponseSchema,
  404: errorResponseSchema,
} as const;

/** POST, а не GET: ответ не кэшируется и не предзагружается (§6.2). Пишет `contact_reveals`. */
export const supplierContactsRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/suppliers/:id/contacts',
  auth: 'session',
  requiresAccess: true,
  schema: {
    params: idParamsSchema,
    response: { 200: supplierContactsResponseSchema, ...paidResponses },
  },
});

export const suppliersRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/suppliers',
  auth: 'session',
  requiresAccess: true,
  schema: {
    querystring: supplierListQuerySchema,
    response: { 200: supplierPageSchema, ...paidResponses },
  },
});

/**
 * «ТОП поставщики недели» на главной [9453] (этап 6.5, решение заказчика 30.09.2026): первые
 * `TOP_SUPPLIERS_LIMIT` видимых поставщиков с флагом `is_top` из админки, в порядке списка —
 * `sort_order`, имя (§19 п. 36). Аватар — `supplier-thumb`, как в списке. Без доступа — 402:
 * клиент показывает в блоке карточку подписки (замок конкурента не переносим).
 */
export const topSuppliersRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/suppliers/top',
  auth: 'session',
  requiresAccess: true,
  schema: {
    response: {
      200: topSuppliersResponseSchema,
      ...sessionErrorResponses,
      402: paymentRequiredResponseSchema,
    },
  },
});

export const supplierRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/suppliers/:id',
  auth: 'session',
  requiresAccess: true,
  schema: { params: idParamsSchema, response: { 200: supplierSchema, ...paidResponses } },
});

/** Ассортимент [9317]: новые сначала, сортировки в UI нет (§6.2). Фото — `card`. */
export const supplierProductsRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/suppliers/:id/products',
  auth: 'session',
  requiresAccess: true,
  schema: {
    params: idParamsSchema,
    querystring: pageQuerySchema,
    response: { 200: productPageSchema, ...paidResponses },
  },
});
