import {
  type AdminSupplier,
  adminSupplierAvatarDeleteRoute,
  adminSupplierAvatarRoute,
  adminSupplierCreateRoute,
  adminSupplierDeleteRoute,
  adminSupplierGetRoute,
  adminSupplierListRoute,
  adminSupplierReorderRoute,
  adminSupplierUpdateRoute,
} from '@tema/contracts';
import type { Database, Supplier } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import { photoDto } from '../catalog/photos.ts';
import { supplierContactWarnings } from '../catalog/writer.ts';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { actorOf } from './guard.ts';
import { adminPageWindow, containsPattern, iso, orderClause } from './list.ts';

// Поставщики в админке (PLAN §11): имя, описание, аватар, корневые категории (мультивыбор),
// порядок, контакты разных типов, флаг «ТОП недели» [9453], предупреждение о контакте в имени.
// Чтение — прямыми запросами; запись — только CatalogWriter (§9): нормализация контактов
// (`validateContact`), журнал, задача `images.process` для аватара.

type SupplierRow = Supplier & { product_count: number };

/** Товаров поставщика в любом статусе: с товарами удалить нельзя, только выключить. */
const supplierProductCount = sql<number>`(
  SELECT count(*)::int FROM products p WHERE p.supplier_id = s.id
)`;

/** DTO страницы поставщиков: категории и контакты — двумя запросами на всю страницу. */
async function supplierDtos(
  db: Database,
  imgproxy: ImgproxySigner,
  rows: readonly SupplierRow[],
): Promise<AdminSupplier[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [categories, contacts] = await Promise.all([
    db
      .selectFrom('supplier_categories')
      .select(['supplier_id', 'category_id'])
      .where('supplier_id', 'in', ids)
      .orderBy('category_id')
      .execute(),
    db
      .selectFrom('supplier_contacts')
      .select(['id', 'supplier_id', 'type', 'value', 'sort_order'])
      .where('supplier_id', 'in', ids)
      .orderBy('sort_order')
      .orderBy('id')
      .execute(),
  ]);
  const categoriesOf = new Map<string, string[]>();
  for (const row of categories) {
    const list = categoriesOf.get(row.supplier_id) ?? [];
    list.push(row.category_id);
    categoriesOf.set(row.supplier_id, list);
  }
  const contactsOf = new Map<string, AdminSupplier['contacts']>();
  for (const row of contacts) {
    const list = contactsOf.get(row.supplier_id) ?? [];
    list.push({ id: row.id, type: row.type, value: row.value, sort_order: row.sort_order });
    contactsOf.set(row.supplier_id, list);
  }
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    avatar: photoDto(
      imgproxy,
      {
        key: row.avatar_key,
        width: row.avatar_w,
        height: row.avatar_h,
        thumbhash: row.avatar_thumbhash,
      },
      'supplier-hero',
    ),
    avatar_pending: row.avatar_upload_key !== null,
    sort_order: row.sort_order,
    is_active: row.is_active,
    is_top: row.is_top,
    source: row.source,
    external_ref: row.external_ref,
    category_ids: categoriesOf.get(row.id) ?? [],
    contacts: contactsOf.get(row.id) ?? [],
    product_count: row.product_count,
    // Контакт в имени — предупреждение модератору, как у товара (writer.ts).
    contact_warnings: supplierContactWarnings(row),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  }));
}

export async function loadAdminSupplier(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
): Promise<AdminSupplier> {
  const row = await db
    .selectFrom('suppliers as s')
    .selectAll('s')
    .select(supplierProductCount.as('product_count'))
    .where('s.id', '=', id)
    .executeTakeFirst();
  const [dto] = row === undefined ? [] : await supplierDtos(db, imgproxy, [row]);
  if (dto === undefined) throw new ApiError('not_found', `Поставщик ${id} не найден`);
  return dto;
}

export const adminSupplierRoutes: AdminRouteModule = (app, ctx) => {
  const { db, imgproxy, writer } = ctx;

  app.route({
    ...ctx.route(adminSupplierListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const base = db
        .selectFrom('suppliers as s')
        .$if(query.q !== undefined, (qb) =>
          qb.where(sql<boolean>`lower(s.name) LIKE ${containsPattern(query.q ?? '')}`),
        )
        .$if(query.category_id !== undefined, (qb) =>
          qb.where(({ exists, selectFrom }) =>
            exists(
              selectFrom('supplier_categories as sc')
                .select('sc.supplier_id')
                .whereRef('sc.supplier_id', '=', 's.id')
                .where('sc.category_id', '=', query.category_id ?? ''),
            ),
          ),
        )
        .$if(query.is_active !== undefined, (qb) =>
          qb.where('s.is_active', '=', query.is_active ?? true),
        )
        .$if(query.is_top !== undefined, (qb) => qb.where('s.is_top', '=', query.is_top ?? false));
      // При равном sort_order — по имени, как в списке Mini App и в reorder (§19 п. 36).
      const tieBreak = query._sort === 'sort_order' ? ['s.name'] : [];
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .selectAll('s')
          .select(supplierProductCount.as('product_count'))
          .orderBy(orderClause(`s.${query._sort}`, query._order, 's.id', tieBreak))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: await supplierDtos(db, imgproxy, rows), total: Number(counted.total) };
    },
  });

  app.route({
    ...ctx.route(adminSupplierGetRoute),
    handler: async (request) => loadAdminSupplier(db, imgproxy, request.params.id),
  });

  app.route({
    ...ctx.route(adminSupplierCreateRoute),
    handler: async (request) => {
      const { supplier } = await writer.createSupplier(actorOf(request), request.body);
      return loadAdminSupplier(db, imgproxy, supplier.id);
    },
  });

  app.route({
    ...ctx.route(adminSupplierUpdateRoute),
    handler: async (request) => {
      await writer.updateSupplier(actorOf(request), request.params.id, request.body);
      return loadAdminSupplier(db, imgproxy, request.params.id);
    },
  });

  app.route({
    ...ctx.route(adminSupplierDeleteRoute),
    handler: async (request) => {
      await writer.deleteSupplier(actorOf(request), request.params.id);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminSupplierReorderRoute),
    handler: async (request) => {
      await writer.reorderSuppliers(actorOf(request), request.body.ids);
      return { ok: true as const };
    },
  });

  // Аватар: загрузка → `images.process` (пресеты supplier-*, §5.4) → `avatar_*`. Ответ 202:
  // запись обновит worker, форма перечитывает поставщика.
  app.route({
    ...ctx.route(adminSupplierAvatarRoute),
    handler: async (request, reply) => {
      await writer.setSupplierAvatar(actorOf(request), request.params.id, request.body.upload_key);
      return reply.code(202).send({ status: 'processing' as const });
    },
  });

  app.route({
    ...ctx.route(adminSupplierAvatarDeleteRoute),
    handler: async (request) => {
      await writer.removeSupplierAvatar(actorOf(request), request.params.id);
      return loadAdminSupplier(db, imgproxy, request.params.id);
    },
  });
};
