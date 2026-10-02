import { routes } from '@tema/contracts';
import { productIsVisible } from '@tema/db';
import { RANKING_VERSION } from '@tema/domain';
import { MarketplaceError } from '@tema/marketplaces';
import { BasketError } from '@tema/marketplaces/basket';
import type { BasketSession } from '@tema/marketplaces/basket-service';
import { SearchStoreError } from '@tema/marketplaces/service';
import type { FastifyReply } from 'fastify';
import type { RouteModule } from '../app.ts';
import { requireUser } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { toProductCards } from './products.ts';
import { createRateLimitHook } from './rate-limit.ts';

// PLAN §6.5.10: приватная корзина; в ответе нет shareId/URL состава, контактов или cached DTO.
export const basketRoutes: RouteModule = (app, ctx) => {
  const limit = createRateLimitHook({ db: ctx.db, valkey: ctx.valkey, now: ctx.now }, ['api']);
  const failure = (error: unknown, reply: FastifyReply) => {
    if (
      error instanceof MarketplaceError &&
      (error.code === 'invalid_url' || error.code === 'unsupported_url')
    )
      return reply.code(400).send({ status: 'failed', code: error.code });
    if (error instanceof BasketError)
      return reply
        .code(error.code === 'source_unavailable' ? 503 : 400)
        .send({ status: 'failed', code: error.code });
    if (error instanceof SearchStoreError) {
      if (error.code === 'not_found') throw new ApiError('not_found', 'Подбор корзины не найден');
      return reply
        .code(error.code === 'expired' ? 410 : error.code === 'rate_limited' ? 429 : 503)
        .send({ status: 'failed', code: error.code });
    }
    return reply.code(503).send({ status: 'failed', code: 'busy' });
  };
  app.route({
    ...ctx.route(routes.basketSearchStart),
    onResponse: async (_request, reply) =>
      ctx.metrics.marketplaceSeconds.observe(
        { operation: 'basket_start', status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      ),
    handler: async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      await limit(request, reply);
      if (!ctx.basket)
        return reply.code(503).send({ status: 'failed', code: 'source_unavailable' });
      try {
        const result = await ctx.basket.start(requireUser(request).id, request.body.url);
        if (result.status === 'ready') return reply.send({ status: 'ready', search_id: result.id });
        const current = await ctx.basket.read(requireUser(request).id, result.id);
        return reply.code(202).send({
          status: 'pending',
          search_id: result.id,
          phase: current.phase,
          completed: current.completed,
          total: current.total,
          retry_after_ms: 2000,
        });
      } catch (error) {
        return failure(error, reply);
      }
    },
  });
  app.route({
    ...ctx.route(routes.basketSearchResult),
    onResponse: async (_request, reply) =>
      ctx.metrics.marketplaceSeconds.observe(
        { operation: 'basket_result', status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      ),
    handler: async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      await limit(request, reply);
      if (!ctx.basket)
        return reply.code(503).send({ status: 'failed', code: 'source_unavailable' });
      let session: BasketSession;
      try {
        session = await ctx.basket.read(requireUser(request).id, request.params.search_id);
      } catch (error) {
        return failure(error, reply);
      }
      if (session.status === 'pending')
        return {
          status: 'pending' as const,
          search_id: session.id,
          phase: session.phase,
          completed: session.completed,
          total: session.total,
          retry_after_ms: 2000 as const,
        };
      if (session.status === 'failed')
        return { status: 'failed' as const, code: session.code ?? ('source_unavailable' as const) };
      const version = (
        await ctx.db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow()
      ).catalog_version;
      if (version !== session.version || session.ranking_version !== RANKING_VERSION)
        return reply.code(409).send({ status: 'failed', code: 'catalog_changed' });
      const ids = [
        ...new Set(session.items?.flatMap((row) => row.ranked.map((candidate) => candidate.id))),
      ];
      const visible = ids.length
        ? await ctx.db
            .selectFrom('products as p')
            .select(['p.id', 'p.title', 'p.price_rub', 'p.old_price_rub', 'p.is_hot'])
            .where('p.id', 'in', ids)
            .where(productIsVisible('p'))
            .execute()
        : [];
      const cards = await toProductCards(ctx.db, ctx.imgproxy, visible, 'card');
      const byId = new Map(cards.map((card) => [card.id, card]));
      return {
        status: 'ready' as const,
        search_id: session.id,
        catalog_version: session.version ?? 0,
        ranking_version: session.ranking_version ?? RANKING_VERSION,
        items: (session.items ?? []).map((row) => ({
          line_id: row.line_id,
          product_id: row.product_id,
          variant_id: row.variant_id,
          quantity: row.quantity,
          ...(row.source
            ? {
                source: {
                  marketplace: row.source.marketplace,
                  product_id: row.source.product_id,
                  canonical_url: row.source.canonical_url,
                  title: row.source.title,
                },
              }
            : {}),
          candidates: row.ranked.flatMap(({ id }) => {
            const card = byId.get(id);
            return card ? [card] : [];
          }),
          selected: row.selected && byId.has(row.selected) ? row.selected : null,
          ...(row.code ? { code: row.code } : {}),
        })),
      };
    },
  });
};
