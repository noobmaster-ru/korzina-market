import { type HealthResponse, healthRoute } from '@tema/contracts';
import type { RouteModule } from '../app.ts';
import { withTimeout } from '../timeout.ts';

type CheckStatus = HealthResponse['status'];

/**
 * GET /api/health — liveness и готовность: Postgres (`select 1`) и Valkey (`PING`).
 * Любая зависимость недоступна → 503: Caddy уводит трафик на второй процесс API (§13.1),
 * внешний uptime поднимает алерт (§13.4).
 */
export const healthRoutes: RouteModule = (app, ctx) => {
  const check = async (name: string, probe: () => Promise<unknown>): Promise<CheckStatus> => {
    try {
      await withTimeout(probe(), ctx.healthTimeoutMs, name);
      return 'ok';
    } catch (err) {
      app.log.warn({ err, check: name }, 'health: зависимость недоступна');
      return 'fail';
    }
  };

  app.route({
    ...ctx.route(healthRoute),
    // Caddy и Docker опрашивают маршрут каждые 5–10 с: успешные запросы в лог не пишем.
    logLevel: 'warn',
    handler: async (_request, reply) => {
      const [postgres, valkey] = await Promise.all([
        check('postgres', () => ctx.db.selectNoFrom((eb) => eb.lit(1).as('ok')).execute()),
        check('valkey', () => ctx.valkey.ping()),
      ]);
      const status: CheckStatus = postgres === 'ok' && valkey === 'ok' ? 'ok' : 'fail';
      reply.header('cache-control', 'no-store');
      return reply.code(status === 'ok' ? 200 : 503).send({ status, checks: { postgres, valkey } });
    },
  });
};
