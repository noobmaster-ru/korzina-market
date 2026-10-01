import { decodeCursor, encodeCursor, routes } from '@tema/contracts';
import { productIsVisible } from '@tema/db';
import { MarketplaceError } from '@tema/marketplaces';
import { type SearchSession, SearchStoreError } from '@tema/marketplaces/service';
import type { FastifyReply } from 'fastify';
import type { RouteModule } from '../app.ts';
import { requireUser } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { toProductCards } from './products.ts';
import { createRateLimitHook } from './rate-limit.ts';
export const marketplaceRoutes: RouteModule = (app, ctx) => {
  const limit = createRateLimitHook({ db: ctx.db, valkey: ctx.valkey, now: ctx.now }, ['api']);
  function failure(error: unknown, reply: FastifyReply) {
    if (error instanceof MarketplaceError)
      return reply
        .code(error.code === 'source_unavailable' ? 503 : 400)
        .send({ status: 'failed', code: error.code });
    if (error instanceof SearchStoreError) {
      if (error.code === 'not_found') throw new ApiError('not_found', 'Поиск не найден');
      const status = error.code === 'expired' ? 410 : error.code === 'rate_limited' ? 429 : 503;
      return reply.code(status).send({ status: 'failed', code: error.code });
    }
    // Ни внутренние сообщения Redis/очереди, ни внешние URL не уходят в лог/ответ.
    return reply.code(503).send({ status: 'failed', code: 'busy' });
  }
  app.route({
    ...ctx.route(routes.linkSearchStart),
    onResponse: async (_request, reply) => {
      ctx.metrics.marketplaceSeconds.observe(
        { operation: 'start', status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      );
    },
    handler: async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      await limit(request, reply);
      if (!ctx.marketplace)
        return reply.code(503).send({ status: 'failed', code: 'source_unavailable' });
      try {
        const result = await ctx.marketplace.start(requireUser(request).id, request.body.url);
        if (result.status === 'ready') return reply.send({ status: 'ready', search_id: result.id });
        return reply.code(202).send({
          status: 'pending',
          search_id: result.id,
          retry_after_ms: 2000,
          phase: 'fetching',
        });
      } catch (error) {
        return failure(error, reply);
      }
    },
  });
  app.route({
    ...ctx.route(routes.linkSearchResult),
    onResponse: async (_request, reply) => {
      ctx.metrics.marketplaceSeconds.observe(
        { operation: 'result', status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      );
    },
    handler: async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      await limit(request, reply);
      if (!ctx.marketplace)
        return reply.code(503).send({ status: 'failed', code: 'source_unavailable' });
      let session: SearchSession;
      try {
        session = await ctx.marketplace.read(requireUser(request).id, request.params.search_id);
      } catch (error) {
        return failure(error, reply);
      }
      const id = request.params.search_id;
      if (session.status === 'pending')
        return {
          status: 'pending' as const,
          search_id: id,
          retry_after_ms: 2000 as const,
          phase: session.phase ?? 'fetching',
          ...(session.url ? { canonical_url: session.url } : {}),
        };
      if (session.status === 'failed' || !session.source || !session.ranked)
        return {
          status: 'failed' as const,
          code: session.code ?? ('source_unavailable' as const),
          ...(session.url ? { canonical_url: session.url } : {}),
        };
      const cursor = request.query.cursor ? decodeCursor(request.query.cursor) : null;
      let offset = 0;
      if (request.query.cursor) {
        if (
          !cursor ||
          cursor[0] !== id ||
          typeof cursor[2] !== 'number' ||
          !Number.isInteger(cursor[2]) ||
          cursor[2] < 0 ||
          cursor[2] > 500
        )
          throw new ApiError('bad_request', 'Некорректный курсор');
        if (cursor[1] !== session.version || cursor[3] !== (session.ranking_version ?? 'unknown'))
          return reply.code(409).send({ status: 'failed', code: 'catalog_changed' });
        offset = cursor[2];
      }
      // Повторно применяем видимость и читаем актуальные цены/фото; сохранённые IDs — не DTO.
      const ids = session.ranked.slice(offset).map((row) => row.id);
      const visible =
        ids.length === 0
          ? []
          : await ctx.db
              .selectFrom('products as p')
              .select(['p.id', 'p.title', 'p.price_rub', 'p.old_price_rub', 'p.is_hot'])
              .where('p.id', 'in', ids)
              .where(productIsVisible('p'))
              .execute();
      const byId = new Map(visible.map((row) => [row.id, row]));
      const page = ids
        .flatMap((productId) => {
          const row = byId.get(productId);
          return row ? [row] : [];
        })
        .slice(0, request.query.limit);
      const last = page.at(-1),
        next = last ? offset + ids.indexOf(last.id) + 1 : session.ranked.length;
      const { marketplace, product_id, canonical_url, title } = session.source;
      return {
        status: 'ready' as const,
        search_id: id,
        source: { marketplace, product_id, canonical_url, title },
        catalog_version: session.version ?? 0,
        ranking_version: session.ranking_version ?? 'unknown',
        items: await toProductCards(ctx.db, ctx.imgproxy, page, 'card'),
        next_cursor:
          next < session.ranked.length
            ? encodeCursor([id, session.version ?? 0, next, session.ranking_version ?? 'unknown'])
            : null,
      };
    },
  });
};
