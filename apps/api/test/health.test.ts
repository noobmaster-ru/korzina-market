import { healthResponseSchema } from '@tema/contracts';
import { createDb, type Database } from '@tema/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createValkey, type Valkey } from '../src/valkey.ts';
import { createLogCapture, createTestContext, type TestContext } from './helpers.ts';

// Порт 1 на localhost закрыт: соединение отклоняется сразу.
const DEAD_POSTGRES_URL = 'postgres://tema:tema@127.0.0.1:1/tema';
const DEAD_VALKEY_URL = 'redis://127.0.0.1:1';

async function getHealth(ctx: TestContext) {
  const response = await ctx.app.inject({ method: 'GET', url: '/api/health' });
  return {
    statusCode: response.statusCode,
    cacheControl: response.headers['cache-control'],
    body: healthResponseSchema.parse(response.json()),
  };
}

describe('GET /api/health', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('Postgres и Valkey живы → 200', async () => {
    const health = await getHealth(ctx);
    expect(health.statusCode).toBe(200);
    expect(health.cacheControl).toBe('no-store');
    expect(health.body).toEqual({ status: 'ok', checks: { postgres: 'ok', valkey: 'ok' } });
  });

  it('успешные проверки не пишутся в лог (Caddy опрашивает каждые 5 с)', async () => {
    const from = ctx.logs.lines.length;
    await getHealth(ctx);
    expect(ctx.logs.lines.slice(from).join('')).not.toContain('/api/health');
  });
});

describe('GET /api/health при недоступных зависимостях', () => {
  let deadDb: Database;
  let deadValkey: Valkey;

  beforeAll(async () => {
    deadDb = createDb({ connectionString: DEAD_POSTGRES_URL, maxConnections: 1 });
  });

  afterAll(async () => {
    deadValkey?.disconnect();
    await deadDb?.destroy();
  });

  it('Postgres недоступен → 503, postgres: fail', async () => {
    const ctx = await createTestContext({ deps: { db: deadDb } });
    try {
      const health = await getHealth(ctx);
      expect(health.statusCode).toBe(503);
      expect(health.body).toEqual({ status: 'fail', checks: { postgres: 'fail', valkey: 'ok' } });
    } finally {
      await ctx.close();
    }
  });

  it('Valkey недоступен → 503, valkey: fail', async () => {
    deadValkey = createValkey(DEAD_VALKEY_URL, { logger: createLogCapture().logger });
    const ctx = await createTestContext({ deps: { valkey: deadValkey, healthTimeoutMs: 300 } });
    try {
      const health = await getHealth(ctx);
      expect(health.statusCode).toBe(503);
      expect(health.body).toEqual({ status: 'fail', checks: { postgres: 'ok', valkey: 'fail' } });
    } finally {
      await ctx.close();
    }
  });

  it('зависшая зависимость не держит ответ дольше таймаута', async () => {
    const hanging = { ping: () => new Promise<never>(() => {}) } as unknown as Valkey;
    const ctx = await createTestContext({ deps: { valkey: hanging, healthTimeoutMs: 200 } });
    try {
      const started = Date.now();
      const health = await getHealth(ctx);
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(health.statusCode).toBe(503);
      expect(health.body.checks).toEqual({ postgres: 'ok', valkey: 'fail' });
    } finally {
      await ctx.close();
    }
  });
});
