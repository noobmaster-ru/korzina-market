import { bearerAuthorization } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { relaxRateLimits, signIn } from './catalog/fixtures.ts';
import { createTestContext, type TestContext } from './helpers.ts';

// RUM (§5.3): web-vitals Mini App → POST /api/v1/rum → гистограммы Prometheus в разрезе клиента
// Telegram; Prometheus забирает их с внутреннего GET /metrics (src/metrics.ts).

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
  await relaxRateLimits(ctx.db);
});

afterAll(async () => {
  await ctx?.close();
});

const metricsText = async () => {
  const response = await ctx.app.inject({ method: 'GET', url: '/metrics' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/);
  return response.body;
};

describe('POST /api/v1/rum', () => {
  it('метрики — в гистограммы по клиенту: время в секундах, CLS как есть', async () => {
    const user = await signIn(ctx);
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/rum',
      headers: { authorization: bearerAuthorization(user.token) },
      payload: {
        platform: 'android',
        metrics: [
          { name: 'LCP', value: 1800 },
          { name: 'FCP', value: 700 },
          { name: 'CLS', value: 0.02 },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
    expect(response.headers['cache-control']).toBe('no-store');

    const text = await metricsText();
    // LCP 1,8 с — в корзине ≤ 2, но не ≤ 1,5.
    expect(text).toContain('tema_rum_seconds_bucket{le="2",metric="lcp",platform="android"} 1');
    expect(text).toContain('tema_rum_seconds_bucket{le="1.5",metric="lcp",platform="android"} 0');
    expect(text).toContain('tema_rum_seconds_sum{metric="fcp",platform="android"} 0.7');
    expect(text).toContain('tema_rum_cls_bucket{le="0.025",platform="android"} 1');
    expect(text).toContain('tema_rum_cls_count{platform="android"} 1');
  });

  it('без сессии — 401, в метрики ничего не попадает', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/rum',
      payload: { platform: 'ios', metrics: [{ name: 'INP', value: 120 }] },
    });
    expect(response.statusCode).toBe(401);
    expect(await metricsText()).not.toContain('platform="ios"');
  });

  it('клиент не из списка — 400: метки Prometheus не растут от произвольных строк', async () => {
    const user = await signIn(ctx);
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/rum',
      headers: { authorization: bearerAuthorization(user.token) },
      payload: { platform: 'x'.repeat(40), metrics: [{ name: 'LCP', value: 1 }] },
    });
    expect(response.statusCode).toBe(400);
    expect(await metricsText()).not.toContain('x'.repeat(40));
  });
});

describe('GET /metrics', () => {
  it('отдаёт реестр приложения и не входит в /api (Caddy наружу его не проксирует)', async () => {
    const text = await metricsText();
    expect(text).toContain('# TYPE tema_rum_seconds histogram');
    expect(text).toContain('# TYPE tema_rum_cls histogram');
    const underApi = await ctx.app.inject({ method: 'GET', url: '/api/metrics' });
    expect(underApi.statusCode).toBe(404);
  });
});
