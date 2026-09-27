import { defineRoute, errorResponseSchema } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { routeFromContract } from '../src/auth.ts';
import {
  createTestContext,
  FAILURE_SECRET,
  failingRoute,
  ipRoute,
  type TestContext,
} from './helpers.ts';

describe('обработка ошибок', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('неизвестный маршрут → 404 в едином формате', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/v1/nope' });
    expect(response.statusCode).toBe(404);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('not_found');
  });

  it('маршруты только под /api: без префикса — 404 (Caddy префикс не срезает, §4)', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(404);
  });

  it('исключение в обработчике → 500 internal без деталей, детали — в логе', async () => {
    const from = ctx.logs.lines.length;
    const response = await ctx.app.inject({ method: 'GET', url: failingRoute.path });
    expect(response.statusCode).toBe(500);
    const body = errorResponseSchema.parse(response.json());
    expect(body.error.code).toBe('internal');
    expect(response.body).not.toContain(FAILURE_SECRET);
    expect(ctx.logs.lines.slice(from).join('')).toContain(FAILURE_SECRET);
  });
});

describe('trustProxy (§6.2, §13.1)', () => {
  const forwarded = { 'x-forwarded-for': '203.0.113.7' };

  async function ipSeenBy(trustProxy: readonly string[]) {
    const ctx = await createTestContext({ trustProxy });
    try {
      // inject приходит с 127.0.0.1 — как Caddy в dev.
      const response = await ctx.app.inject({
        method: 'GET',
        url: ipRoute.path,
        headers: forwarded,
      });
      return (response.json() as { ip: string }).ip;
    } finally {
      await ctx.close();
    }
  }

  it('X-Forwarded-For от адреса Caddy учитывается', async () => {
    expect(await ipSeenBy(['127.0.0.1'])).toBe('203.0.113.7');
  });

  it('от любого другого адреса — игнорируется', async () => {
    expect(await ipSeenBy(['172.30.0.10'])).toBe('127.0.0.1');
    expect(await ipSeenBy([])).toBe('127.0.0.1');
  });
});

describe('routeFromContract', () => {
  const session = async () => {};

  it('маршрут с requiresAccess без хука доступа не регистрируется (paywall)', () => {
    const paid = defineRoute({
      method: 'GET',
      path: '/api/v1/__test/paid',
      auth: 'session',
      requiresAccess: true,
      schema: { response: { 200: z.object({}), 402: errorResponseSchema } },
    });
    expect(() => routeFromContract(paid, { session })).toThrow(/хука проверки доступа/);
    const access = async () => {};
    expect(routeFromContract(paid, { session, access }).onRequest).toEqual([session, access]);
  });

  it('маршрут админки через него не собирается: без своего хука он был бы публичным', () => {
    const admin = defineRoute({
      method: 'GET',
      path: '/api/admin/v1/__test',
      auth: 'admin',
      adminRoles: ['admin'],
      requiresAccess: false,
      schema: { response: { 200: z.object({}) } },
    });
    expect(() => routeFromContract(admin, { session })).toThrow(/admin\/routes\.ts/);
  });
});
