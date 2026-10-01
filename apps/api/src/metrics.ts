import { Histogram, Registry } from '@prometheus-io/client';
import type { RouteModule } from './app.ts';

// Метрики API для Prometheus (§13.4): `GET /metrics` на порту API. Caddy проксирует наружу только
// /api и /pay (infra/caddy/Caddyfile.prod), поэтому /metrics видит лишь Prometheus во внутренней
// сети (infra/monitoring, задание api). Пока здесь RUM (§5.3); 5xx, p95 и отставание pg-boss
// (§13.4) — вместе с алертами (этап 8.3). Клиент — @prometheus-io/client (бывший prom-client,
// тот помечен устаревшим). Реестр — свой у каждого приложения, не глобальный реестр клиента:
// тесты собирают по приложению на файл.

/** Корзины времени web-vitals, секунды: вокруг бюджетов §5.3 (INP 0,2, FCP 1, LCP 1,5 и 2,5). */
const TIME_BUCKETS = [0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 6, 10];

/** Корзины CLS: бюджет 0,05 (§5.3). */
const CLS_BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5, 1];

export interface AppMetrics {
  readonly registry: Registry;
  readonly marketplaceSeconds: Histogram<'operation' | 'status'>;
  /** FCP, LCP, INP и TTFB с устройств, секунды: метрика (`lcp`…) и клиент Telegram. */
  readonly rumSeconds: Histogram<'metric' | 'platform'>;
  /** CLS с устройств по клиенту Telegram. */
  readonly rumCls: Histogram<'platform'>;
}

export function createMetrics(): AppMetrics {
  const registry = new Registry();
  return {
    registry,
    marketplaceSeconds: new Histogram({
      name: 'tema_marketplace_api_seconds',
      help: 'Время API поиска по ссылке, секунды',
      labelNames: ['operation', 'status'],
      buckets: TIME_BUCKETS,
      registers: [registry],
    }),
    rumSeconds: new Histogram({
      name: 'tema_rum_seconds',
      help: 'Web vitals Mini App с устройств (FCP, LCP, INP, TTFB), секунды',
      labelNames: ['metric', 'platform'],
      buckets: TIME_BUCKETS,
      registers: [registry],
    }),
    rumCls: new Histogram({
      name: 'tema_rum_cls',
      help: 'CLS Mini App с устройств',
      labelNames: ['platform'],
      buckets: CLS_BUCKETS,
      registers: [registry],
    }),
  };
}

export const metricsRoutes: RouteModule = (app, ctx) => {
  app.route({
    method: 'GET',
    url: '/metrics',
    // Prometheus опрашивает каждые 30 с: успешные запросы в лог не пишем.
    logLevel: 'warn',
    handler: async (_request, reply) => {
      reply.header('content-type', ctx.metrics.registry.contentType);
      return ctx.metrics.registry.metrics();
    },
  });
};
