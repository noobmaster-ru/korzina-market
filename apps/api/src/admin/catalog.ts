import {
  type AdminCategory,
  type AdminFaqItem,
  type AdminTile,
  adminCategoryCreateRoute,
  adminCategoryDeleteRoute,
  adminCategoryGetRoute,
  adminCategoryImageDeleteRoute,
  adminCategoryImageRoute,
  adminCategoryListRoute,
  adminCategoryReorderRoute,
  adminCategoryUpdateRoute,
  adminFaqCreateRoute,
  adminFaqDeleteRoute,
  adminFaqGetRoute,
  adminFaqListRoute,
  adminFaqReorderRoute,
  adminFaqUpdateRoute,
  adminTileCreateRoute,
  adminTileDeleteRoute,
  adminTileGetRoute,
  adminTileImageDeleteRoute,
  adminTileImageRoute,
  adminTileListRoute,
  adminTileReorderRoute,
  adminTileUpdateRoute,
} from '@tema/contracts';
import type { Category, Database, FaqItem, Tile } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { actorOf } from './guard.ts';
import { adminPageWindow, containsPattern, iso, orderClause } from './list.ts';

// Категории, плитки и FAQ приложения в админке (PLAN §11). Чтение — прямыми запросами,
// любая запись — только через CatalogWriter (§9): валидация, журнал `audit_log`, задачи
// `images.process`; версию кэша каталога (§6.4) поднимает триггер БД при COMMIT.

const PROCESSING = { status: 'processing' as const };

// ─── Категории ─────────────────────────────────────────────────────────────

type CategoryRow = Category & { product_count: number };

/** Товаров в категории: у подкатегории — свои, у корневой — во всех её подкатегориях. */
const categoryProductCount = sql<number>`(
  SELECT count(*)::int FROM products p
  JOIN categories s ON s.id = p.category_id
  WHERE s.id = c.id OR s.parent_id = c.id
)`;

function categoryDto(imgproxy: ImgproxySigner, row: CategoryRow): AdminCategory {
  return {
    id: row.id,
    parent_id: row.parent_id,
    title: row.title,
    image: row.image_key === null ? null : imgproxy.sources(row.image_key, 'thumb'),
    image_pending: row.image_upload_key !== null,
    sort_order: row.sort_order,
    is_active: row.is_active,
    product_count: row.product_count,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function loadCategory(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
): Promise<AdminCategory> {
  const row = await db
    .selectFrom('categories as c')
    .selectAll('c')
    .select(categoryProductCount.as('product_count'))
    .where('c.id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw new ApiError('not_found', `Категория ${id} не найдена`);
  return categoryDto(imgproxy, row);
}

// ─── Плитки ────────────────────────────────────────────────────────────────

function tileDto(imgproxy: ImgproxySigner, row: Tile): AdminTile {
  return {
    id: row.id,
    title: row.title,
    image: row.image_key === null ? null : imgproxy.sources(row.image_key, 'tile'),
    image_pending: row.image_upload_key !== null,
    target_type: row.target_type,
    target_id: row.target_id,
    sort_order: row.sort_order,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function loadTile(db: Database, imgproxy: ImgproxySigner, id: string): Promise<AdminTile> {
  const row = await db.selectFrom('tiles').selectAll().where('id', '=', id).executeTakeFirst();
  if (row === undefined) throw new ApiError('not_found', `Плитка ${id} не найдена`);
  return tileDto(imgproxy, row);
}

// ─── FAQ ───────────────────────────────────────────────────────────────────

function faqDto(row: FaqItem): AdminFaqItem {
  return {
    id: row.id,
    question: row.question,
    // readonly-массивы из @tema/db → изменяемые массивы DTO.
    answer_blocks: row.answer_blocks.map((block) =>
      block.type === 'paragraph'
        ? { type: 'paragraph', text: block.text }
        : { type: 'bullets', items: [...block.items] },
    ),
    sort_order: row.sort_order,
    is_active: row.is_active,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function loadFaqItem(db: Database, id: string): Promise<AdminFaqItem> {
  const row = await db.selectFrom('faq_items').selectAll().where('id', '=', id).executeTakeFirst();
  if (row === undefined) throw new ApiError('not_found', `Вопрос FAQ ${id} не найден`);
  return faqDto(row);
}

// ─── Маршруты ──────────────────────────────────────────────────────────────

export const adminCatalogRoutes: AdminRouteModule = (app, ctx) => {
  const { db, imgproxy, writer } = ctx;

  // Категории: дерево в 2 уровня, порядок перетаскиванием внутри родителя.
  app.route({
    ...ctx.route(adminCategoryListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const base = db
        .selectFrom('categories as c')
        .$if(query.q !== undefined, (qb) =>
          qb.where(sql<boolean>`lower(c.title) LIKE ${containsPattern(query.q ?? '')}`),
        )
        .$if(query.parent_id === 'root', (qb) => qb.where('c.parent_id', 'is', null))
        .$if(query.parent_id !== undefined && query.parent_id !== 'root', (qb) =>
          qb.where('c.parent_id', '=', query.parent_id ?? ''),
        )
        .$if(query.is_active !== undefined, (qb) =>
          qb.where('c.is_active', '=', query.is_active ?? true),
        );
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .selectAll('c')
          .select(categoryProductCount.as('product_count'))
          .orderBy(orderClause(`c.${query._sort}`, query._order, 'c.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: rows.map((row) => categoryDto(imgproxy, row)), total: counted.total };
    },
  });

  app.route({
    ...ctx.route(adminCategoryGetRoute),
    handler: async (request) => loadCategory(db, imgproxy, request.params.id),
  });

  app.route({
    ...ctx.route(adminCategoryCreateRoute),
    handler: async (request) => {
      const category = await writer.createCategory(actorOf(request), request.body);
      return loadCategory(db, imgproxy, category.id);
    },
  });

  app.route({
    ...ctx.route(adminCategoryUpdateRoute),
    handler: async (request) => {
      await writer.updateCategory(actorOf(request), request.params.id, request.body);
      return loadCategory(db, imgproxy, request.params.id);
    },
  });

  app.route({
    ...ctx.route(adminCategoryDeleteRoute),
    handler: async (request) => {
      await writer.deleteCategory(actorOf(request), request.params.id);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminCategoryReorderRoute),
    handler: async (request) => {
      await writer.reorderCategories(actorOf(request), request.body);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminCategoryImageRoute),
    handler: async (request, reply) => {
      await writer.setCategoryImage(actorOf(request), request.params.id, request.body.upload_key);
      return reply.code(202).send(PROCESSING);
    },
  });

  app.route({
    ...ctx.route(adminCategoryImageDeleteRoute),
    handler: async (request) => {
      await writer.removeCategoryImage(actorOf(request), request.params.id);
      return loadCategory(db, imgproxy, request.params.id);
    },
  });

  // Плитки: один набор и порядок для главной и каталога.
  app.route({
    ...ctx.route(adminTileListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const [counted, rows] = await Promise.all([
        db
          .selectFrom('tiles')
          .select((eb) => eb.fn.countAll<number>().as('total'))
          .executeTakeFirstOrThrow(),
        db
          .selectFrom('tiles')
          .selectAll()
          .orderBy(orderClause(`tiles.${query._sort}`, query._order, 'tiles.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: rows.map((row) => tileDto(imgproxy, row)), total: counted.total };
    },
  });

  app.route({
    ...ctx.route(adminTileGetRoute),
    handler: async (request) => loadTile(db, imgproxy, request.params.id),
  });

  app.route({
    ...ctx.route(adminTileCreateRoute),
    handler: async (request) => {
      const tile = await writer.createTile(actorOf(request), request.body);
      return tileDto(imgproxy, tile);
    },
  });

  app.route({
    ...ctx.route(adminTileUpdateRoute),
    handler: async (request) => {
      const tile = await writer.updateTile(actorOf(request), request.params.id, request.body);
      return tileDto(imgproxy, tile);
    },
  });

  app.route({
    ...ctx.route(adminTileDeleteRoute),
    handler: async (request) => {
      await writer.deleteTile(actorOf(request), request.params.id);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminTileReorderRoute),
    handler: async (request) => {
      await writer.reorderTiles(actorOf(request), request.body.ids);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminTileImageRoute),
    handler: async (request, reply) => {
      await writer.setTileImage(actorOf(request), request.params.id, request.body.upload_key);
      return reply.code(202).send(PROCESSING);
    },
  });

  app.route({
    ...ctx.route(adminTileImageDeleteRoute),
    handler: async (request) => {
      const tile = await writer.removeTileImage(actorOf(request), request.params.id);
      return tileDto(imgproxy, tile);
    },
  });

  // FAQ приложения [9306–9313]: вопрос, блоки ответа (абзацы и списки), порядок.
  app.route({
    ...ctx.route(adminFaqListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const base = db
        .selectFrom('faq_items')
        .$if(query.is_active !== undefined, (qb) =>
          qb.where('is_active', '=', query.is_active ?? true),
        );
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .selectAll()
          .orderBy(orderClause(`faq_items.${query._sort}`, query._order, 'faq_items.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: rows.map(faqDto), total: counted.total };
    },
  });

  app.route({
    ...ctx.route(adminFaqGetRoute),
    handler: async (request) => loadFaqItem(db, request.params.id),
  });

  app.route({
    ...ctx.route(adminFaqCreateRoute),
    handler: async (request) => faqDto(await writer.createFaqItem(actorOf(request), request.body)),
  });

  app.route({
    ...ctx.route(adminFaqUpdateRoute),
    handler: async (request) =>
      faqDto(await writer.updateFaqItem(actorOf(request), request.params.id, request.body)),
  });

  app.route({
    ...ctx.route(adminFaqDeleteRoute),
    handler: async (request) => {
      await writer.deleteFaqItem(actorOf(request), request.params.id);
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminFaqReorderRoute),
    handler: async (request) => {
      await writer.reorderFaqItems(actorOf(request), request.body.ids);
      return { ok: true as const };
    },
  });
};
