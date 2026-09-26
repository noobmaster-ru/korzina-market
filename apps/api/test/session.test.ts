import { randomBytes } from 'node:crypto';
import {
  bearerAuthorization,
  bootstrapResponseSchema,
  errorResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sessionKey } from '../src/sessions.ts';
import {
  createTestContext,
  randomTelegramUser,
  signUser,
  type TestContext,
  whoamiRoute,
} from './helpers.ts';

const SESSION_TTL_S = 120;

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({ sessionTtlSeconds: SESSION_TTL_S });
});

afterAll(async () => {
  await ctx?.close();
});

async function signIn() {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(signUser(randomTelegramUser())) },
  });
  expect(response.statusCode).toBe(200);
  return bootstrapResponseSchema.parse(response.json());
}

function whoami(authorization?: string) {
  return ctx.app.inject({
    method: 'GET',
    url: whoamiRoute.path,
    headers: authorization === undefined ? {} : { authorization },
  });
}

function expectUnauthorized(response: { statusCode: number; json(): unknown }) {
  expect(response.statusCode).toBe(401);
  expect(errorResponseSchema.parse(response.json()).error.code).toBe('unauthorized');
}

describe('Bearer-сессия (§6.1 п. 3)', () => {
  it('валидный токен → доступ, request.user — пользователь сессии', async () => {
    const { session, user } = await signIn();
    const response = await whoami(bearerAuthorization(session.token));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user_id: user.id, platform: 'telegram' });
  });

  it('каждый запрос продлевает TTL сессии (sliding)', async () => {
    const { session } = await signIn();
    const key = sessionKey(session.token);
    await ctx.valkey.client.expire(key, 5);
    expect(await ctx.valkey.client.ttl(key)).toBeLessThanOrEqual(5);

    const response = await whoami(bearerAuthorization(session.token));
    expect(response.statusCode).toBe(200);
    const ttl = await ctx.valkey.client.ttl(key);
    expect(ttl).toBeGreaterThan(SESSION_TTL_S - 5);
    expect(ttl).toBeLessThanOrEqual(SESSION_TTL_S);
  });

  it('неизвестный токен → 401 unauthorized', async () => {
    expectUnauthorized(await whoami(bearerAuthorization(randomBytes(32).toString('base64url'))));
  });

  it('истёкшая (удалённая) сессия → 401 unauthorized', async () => {
    const { session } = await signIn();
    await ctx.valkey.client.del(sessionKey(session.token));
    expectUnauthorized(await whoami(bearerAuthorization(session.token)));
  });

  it('повреждённое значение сессии → 401, а не 500', async () => {
    const { session } = await signIn();
    await ctx.valkey.client.set(sessionKey(session.token), '{"uid":"not-a-uuid"}', 'EX', 60);
    expectUnauthorized(await whoami(bearerAuthorization(session.token)));
  });

  it('без заголовка, с initData вместо токена или с токеном не по формату → 401', async () => {
    expectUnauthorized(await whoami());
    expectUnauthorized(await whoami(tmaAuthorization(signUser(randomTelegramUser()))));
    expectUnauthorized(await whoami('Bearer short'));
    expectUnauthorized(await whoami('Basic dXNlcjpwYXNz'));
  });

  it('схема Bearer без учёта регистра (RFC 9110)', async () => {
    const { session } = await signIn();
    const response = await whoami(`bearer ${session.token}`);
    expect(response.statusCode).toBe(200);
  });
});
