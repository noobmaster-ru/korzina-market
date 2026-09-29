import { routes } from '@tema/contracts';
import type { RouteModule } from '../app.ts';
import { createRateLimitHook } from '../catalog/rate-limit.ts';

/**
 * POST /api/v1/rum (§5.3): web-vitals Mini App → гистограммы Prometheus (src/metrics.ts) по
 * клиенту Telegram. Сессия и общий лимит `api` (§6.4) — как у каталога: клиент шлёт не больше
 * двух пакетов за запуск. Ничего не хранит: данные — только в счётчиках процесса.
 */
export const rumRoutes: RouteModule = (app, ctx) => {
  const limit = createRateLimitHook({ db: ctx.db, valkey: ctx.valkey, now: ctx.now }, ['api']);
  const base = ctx.route(routes.rum);
  const [session, ...rest] = base.onRequest;
  if (session === undefined) {
    throw new Error('POST /api/v1/rum: маршрут требует сессию');
  }
  app.route({
    ...base,
    onRequest: [session, limit, ...rest],
    handler: async (request, reply) => {
      const { platform, metrics } = request.body;
      for (const { name, value } of metrics) {
        if (name === 'CLS') {
          ctx.metrics.rumCls.observe({ platform }, value);
        } else {
          ctx.metrics.rumSeconds.observe({ metric: name.toLowerCase(), platform }, value / 1000);
        }
      }
      reply.header('cache-control', 'no-store');
      return { ok: true as const };
    },
  });
};
