import {
  type AdminProduct,
  type AdminProductImage,
  adminProductCreateRoute,
  adminProductDeleteRoute,
  adminProductGetRoute,
  adminProductImageAddRoute,
  adminProductImageDeleteRoute,
  adminProductImageReorderRoute,
  adminProductListRoute,
  adminProductUpdateRoute,
  type ContactWarning,
} from '@tema/contracts';
import type { Database, ProductImage } from '@tema/db';
import { discountPercent } from '@tema/domain';
import type { ImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import { type ProductRow, productContactWarnings } from '../catalog/writer.ts';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { actorOf } from './guard.ts';
import { adminPageWindow, containsPattern, iso, isoOrNull, orderClause } from './list.ts';

// Товары в админке (PLAN §11): статусы draft/published/archived, флаг Hot, цена и старая цена
// (копейки), фото через Uppy и порядок фото. Запись — только CatalogWriter (§9): проверка
// ссылок и пары цен, журнал, поиск (tsvector — generated/триггер), задача `images.process`.
// Предупреждения о контактах в тексте (§6.2 п. 4) — в каждом ответе с товаром.

const PRODUCT_SELECT = [
  'p.id',
  'p.supplier_id',
  'p.category_id',
  'p.title',
  'p.description',
  'p.price_rub',
  'p.old_price_rub',
  'p.is_hot',
  'p.status',
  'p.source',
  'p.external_ref',
  'p.published_at',
  'p.created_at',
  'p.updated_at',
  's.name as supplier_name',
  'c.title as category_title',
  'c.parent_id as category_parent_id',
] as const;

function productsQuery(db: Database) {
  return db
    .selectFrom('products as p')
    .innerJoin('suppliers as s', 's.id', 'p.supplier_id')
    .innerJoin('categories as c', 'c.id', 'p.category_id');
}

/** Строка `PRODUCT_SELECT`: товар, имя поставщика, подкатегория. */
type ProductListRow = ProductRow & {
  readonly supplier_name: string;
  readonly category_title: string;
  readonly category_parent_id: string | null;
};

/** Фото в админке: все статусы, превью (пресет `card`) — только у обработанных. */
export function productImageDto(imgproxy: ImgproxySigner, row: ProductImage): AdminProductImage {
  return {
    id: row.id,
    status: row.status,
    error: row.error,
    sort_order: row.sort_order,
    width: row.width,
    height: row.height,
    preview:
      row.status === 'ready' && row.s3_key !== null ? imgproxy.sources(row.s3_key, 'card') : null,
  };
}

async function productDtos(
  db: Database,
  imgproxy: ImgproxySigner,
  rows: readonly ProductListRow[],
): Promise<AdminProduct[]> {
  if (rows.length === 0) return [];
  const images = await db
    .selectFrom('product_images')
    .selectAll()
    .where(
      'product_id',
      'in',
      rows.map((row) => row.id),
    )
    .orderBy('product_id')
    .orderBy('sort_order')
    .orderBy('id')
    .execute();
  const imagesOf = new Map<string, AdminProductImage[]>();
  for (const image of images) {
    const list = imagesOf.get(image.product_id) ?? [];
    list.push(productImageDto(imgproxy, image));
    imagesOf.set(image.product_id, list);
  }
  return rows.map((row) => ({
    id: row.id,
    supplier: { id: row.supplier_id, name: row.supplier_name },
    category: { id: row.category_id, title: row.category_title, parent_id: row.category_parent_id },
    title: row.title,
    description: row.description,
    price_rub: row.price_rub,
    old_price_rub: row.old_price_rub,
    discount_percent: discountPercent(row.price_rub, row.old_price_rub),
    is_hot: row.is_hot,
    status: row.status,
    source: row.source,
    external_ref: row.external_ref,
    published_at: isoOrNull(row.published_at),
    images: imagesOf.get(row.id) ?? [],
    contact_warnings: productContactWarnings(row),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  }));
}

/**
 * Товар для ответа админки. `warnings` — предупреждения, которые вернул CatalogWriter при
 * записи (те же, что считает `productContactWarnings`, но источник — сама запись).
 */
export async function loadAdminProduct(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
  warnings?: ContactWarning[],
): Promise<AdminProduct> {
  const row = await productsQuery(db)
    .select(PRODUCT_SELECT)
    .where('p.id', '=', id)
    .executeTakeFirst();
  const [dto] = row === undefined ? [] : await productDtos(db, imgproxy, [row]);
  if (dto === undefined) throw new ApiError('not_found', `Товар ${id} не найден`);
  return warnings === undefined ? dto : { ...dto, contact_warnings: warnings };
}

export const adminProductRoutes: AdminRouteModule = (app, ctx) => {
  const { db, imgproxy, writer } = ctx;

  app.route({
    ...ctx.route(adminProductListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const base = productsQuery(db)
        // Подстрока в названии: trigram GIN по lower(title) (§6.3) обслуживает и LIKE '%…%'.
        .$if(query.q !== undefined, (qb) =>
          qb.where(sql<boolean>`lower(p.title) LIKE ${containsPattern(query.q ?? '')}`),
        )
        .$if(query.supplier_id !== undefined, (qb) =>
          qb.where('p.supplier_id', '=', query.supplier_id ?? ''),
        )
        // Подкатегория — её товары; корневая — товары всех её подкатегорий.
        .$if(query.category_id !== undefined, (qb) =>
          qb.where((eb) =>
            eb.or([
              eb('p.category_id', '=', query.category_id ?? ''),
              eb('c.parent_id', '=', query.category_id ?? ''),
            ]),
          ),
        )
        .$if(query.status !== undefined, (qb) => qb.where('p.status', '=', query.status ?? 'draft'))
        .$if(query.is_hot !== undefined, (qb) => qb.where('p.is_hot', '=', query.is_hot ?? false))
        .$if(query.has_old_price === true, (qb) => qb.where('p.old_price_rub', 'is not', null))
        .$if(query.has_old_price === false, (qb) => qb.where('p.old_price_rub', 'is', null));
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .select(PRODUCT_SELECT)
          .orderBy(orderClause(`p.${query._sort}`, query._order, 'p.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: await productDtos(db, imgproxy, rows), total: Number(counted.total) };
    },
  });

  app.route({
    ...ctx.route(adminProductGetRoute),
    handler: async (request) => loadAdminProduct(db, imgproxy, request.params.id),
  });

  app.route({
    ...ctx.route(adminProductCreateRoute),
    handler: async (request) => {
      const result = await writer.createProduct(actorOf(request), request.body);
      return loadAdminProduct(db, imgproxy, result.product.id, result.contact_warnings);
    },
  });

  // Правка, публикация и архив — одним PATCH (статус — обычное поле, §11).
  app.route({
    ...ctx.route(adminProductUpdateRoute),
    handler: async (request) => {
      const result = await writer.updateProduct(actorOf(request), request.params.id, request.body);
      return loadAdminProduct(db, imgproxy, result.product.id, result.contact_warnings);
    },
  });

  app.route({
    ...ctx.route(adminProductDeleteRoute),
    handler: async (request) => {
      await writer.deleteProduct(actorOf(request), request.params.id);
      return { ok: true as const };
    },
  });

  // Фото: строка `product_images` (pending) + задача `images.process` в одной транзакции (§10).
  app.route({
    ...ctx.route(adminProductImageAddRoute),
    handler: async (request, reply) => {
      const image = await writer.addProductImage(
        actorOf(request),
        request.params.id,
        request.body.upload_key,
      );
      return reply.code(202).send(productImageDto(imgproxy, image));
    },
  });

  app.route({
    ...ctx.route(adminProductImageDeleteRoute),
    handler: async (request) => {
      await writer.deleteProductImage(actorOf(request), request.params.id, request.params.imageId);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminProductImageReorderRoute),
    handler: async (request) => {
      await writer.reorderProductImages(actorOf(request), request.params.id, request.body.ids);
      return { ok: true as const };
    },
  });
};
